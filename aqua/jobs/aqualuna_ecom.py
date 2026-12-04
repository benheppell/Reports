"""Morning job: Aqua Luna e-commerce (ticket sales on aqualuna.com.hk) into public.ecom_report.

Purchase tracking went live in GA4 on 1 December 2026 (first full day 2 December), so every series
starts there. One payload holds day-level rows; the page (/hk/aqualuna/) filters them to whatever
period is picked, so nothing is pre-aggregated here.

    python -m aqua.jobs.aqualuna_ecom            # pull and print a summary
    python -m aqua.jobs.aqualuna_ecom --write    # and upsert public.ecom_report (site 'aqualuna')

Sources, all through GoMarble:
  GA4 377736752 "Aqua Luna GA4" (HKD): sessions, purchases, revenue, funnel events, items, channels,
    paid-search campaigns.
  Google Ads 2501492105 "Aqua Luna" (manager 7441169950). The account bills in GBP; cost is kept in
    GBP and converted on the page at GBP_HKD.
  Meta act_372193305132471 "Aqua Luna": spend, if any.
Guardrails: a failed pull fails the run and writes nothing (yesterday's payload stays); never a zero
for data we did not get.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from ..sources.ga4 import _run
from ..sources.gomarble import GoMarble

SITE = "aqualuna"
START = date(2026, 12, 1)          # purchase tracking went live in GA4
GA4 = "377736752"
GOOGLE = {"customer_id": "2501492105", "manager_id": "7441169950"}
META = "act_372193305132471"
GBP_HKD = 10.0                     # Google Ads bills in GBP; fixed rate, change here if needed
FUNNEL = ["view_item", "add_to_cart", "begin_checkout", "proceed_to_payment", "purchase"]


def _d(s: str) -> str:
    """GA4 yyyymmdd -> yyyy-mm-dd."""
    return f"{s[:4]}-{s[4:6]}-{s[6:]}"


def pull(gm: GoMarble, start: date, end: date) -> dict:
    daily = [{"d": _d(r["date"]), "sessions": r["sessions"], "users": r["totalUsers"],
              "purchases": r["ecommercePurchases"], "revenue": round(r["purchaseRevenue"], 2)}
             for r in _run(gm, GA4, start, end, ["sessions", "totalUsers", "ecommercePurchases", "purchaseRevenue"], ["date"])]
    ev_flt = {"filter": {"fieldName": "eventName", "inListFilter": {"values": FUNNEL}}}
    events = [{"d": _d(r["date"]), "e": r["eventName"], "n": r["eventCount"]}
              for r in _run(gm, GA4, start, end, ["eventCount"], ["date", "eventName"], ev_flt)]
    items = [{"d": _d(r["date"]), "item": r["itemName"], "viewed": r["itemsViewed"], "carted": r["itemsAddedToCart"],
              "bought": r["itemsPurchased"], "revenue": round(r["itemRevenue"], 2)}
             for r in _run(gm, GA4, start, end, ["itemsViewed", "itemsAddedToCart", "itemsPurchased", "itemRevenue"],
                           ["date", "itemName"])
             if r["itemName"] not in ("(not set)", "")]
    channels = [{"d": _d(r["date"]), "ch": r["sessionDefaultChannelGroup"], "sessions": r["sessions"],
                 "purchases": r["transactions"], "revenue": round(r["purchaseRevenue"], 2)}
                for r in _run(gm, GA4, start, end, ["sessions", "transactions", "purchaseRevenue"],
                              ["date", "sessionDefaultChannelGroup"])]
    paid_flt = {"filter": {"fieldName": "sessionDefaultChannelGroup", "stringFilter": {"matchType": "EXACT", "value": "Paid Search"}}}
    paid = [{"d": _d(r["date"]), "c": r["sessionCampaignName"], "sessions": r["sessions"],
             "purchases": r["transactions"], "revenue": round(r["purchaseRevenue"], 2)}
            for r in _run(gm, GA4, start, end, ["sessions", "transactions", "purchaseRevenue"],
                          ["date", "sessionCampaignName"], paid_flt)]

    q = ("SELECT segments.date, campaign.name, metrics.cost_micros, metrics.clicks, metrics.impressions FROM campaign "
         f"WHERE segments.date BETWEEN '{start}' AND '{end}' AND metrics.impressions > 0")
    res = gm.call("google_ads_run_gaql", {**GOOGLE, "query": q})
    if res.get("error") or res.get("response_complete") is False or "results" not in res:
        raise RuntimeError(f"Google Ads {GOOGLE['customer_id']}: {json.dumps(res)[:300]}")
    google = []
    for r in res["results"]:
        m = r.get("metrics", {})
        cost = float(m["cost"]) if "cost" in m else float(m.get("costMicros", 0) or 0) / 1e6
        google.append({"d": r["segments"]["date"], "campaign": r["campaign"].get("name", ""), "cost_gbp": round(cost, 2),
                       "clicks": float(m.get("clicks", 0) or 0), "impr": float(m.get("impressions", 0) or 0)})

    mres = gm.call("facebook_get_adaccount_insights", {
        "act_id": META, "fields": ["spend", "impressions", "inline_link_clicks"], "level": "account", "time_increment": 1,
        "time_range": json.dumps({"since": start.isoformat(), "until": end.isoformat()}), "limit": 500})
    if mres.get("error") or "data" not in mres or (mres.get("_gomarble_meta_insights_data_quality") or {}).get("paging_next_present"):
        raise RuntimeError(f"Meta {META}: {json.dumps(mres)[:300]}")
    meta = [{"d": r["date_start"], "spend": float(r.get("spend", 0) or 0), "clicks": float(r.get("inline_link_clicks", 0) or 0),
             "impr": float(r.get("impressions", 0) or 0)} for r in mres["data"]]

    return {"site": SITE, "name": "Aqua Luna", "ccy": "HKD", "sym": "HK$", "gbp_hkd": GBP_HKD,
            "start": start.isoformat(), "end": end.isoformat(), "first_full_day": "2026-12-02",
            "daily": sorted(daily, key=lambda x: x["d"]), "events": events, "items": items, "channels": channels,
            "paid_campaigns": paid, "google": google, "meta": meta}


def main(argv=None) -> int:
    a = argparse.ArgumentParser()
    a.add_argument("--write", action="store_true")
    args = a.parse_args(argv)
    end = datetime.now(ZoneInfo("Asia/Hong_Kong")).date() - timedelta(days=1)
    if end < START:
        print("nothing to pull yet")
        return 0
    p = pull(GoMarble(), START, end)
    rev = sum(r["revenue"] for r in p["daily"])
    pur = sum(r["purchases"] for r in p["daily"])
    gbp = sum(r["cost_gbp"] for r in p["google"])
    summary = (f"### Aqua Luna e-commerce {START}..{end}\n```\n{len(p['daily'])} days, {pur:.0f} purchases, HK${rev:,.0f} revenue, "
               f"Google £{gbp:,.2f}, Meta {sum(r['spend'] for r in p['meta']):,.2f}; {len(p['items'])} item rows\n```\n")
    print(summary)
    with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a") as fh:
        fh.write(summary)
    if args.write:
        from ..sources.sevenrooms import SevenRooms
        with SevenRooms().conn.cursor() as cur:
            cur.execute("insert into ecom_report (site, payload, updated_at) values (%s, %s, now()) "
                        "on conflict (site) do update set payload = excluded.payload, updated_at = now()",
                        (SITE, json.dumps(p, ensure_ascii=False)))
        print("written")
    return 0


if __name__ == "__main__":
    sys.exit(main())
