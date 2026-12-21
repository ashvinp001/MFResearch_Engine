"""Latest price-index close values for NIFTY indices.

Called by the server for GET /api/nse-indices (no arguments).
Output (stdout, JSON): { "indices": { "OB48": { "name", "value", "previousClose", "change", "percentChange" }, ... },
                         "asOf": "...", "source": "nse"|"yahoo" }

PulseDB stores the Total Return Index (TRI) for NIFTY indices, which is correct for fund benchmarking (SEBI mandate)
but not what users expect on the Market Pulse — financial websites show the price return index.

Primary source: NSE India's allIndices API (all 9 indices in one call).
Fallback: Yahoo Finance v8/chart API (covers 7 of 9; NIFTY 500 and LargeMidcap 250 not available).
"""

from __future__ import annotations

import http.cookiejar
import json
import ssl
import sys
import urllib.request

TIMEOUT = 15

NSE_TO_CODE = {
    "NIFTY 50": "OB48",
    "NIFTY NEXT 50": "OB82",
    "NIFTY 100": "OB44",
    "NIFTY 500": "OB56",
    "NIFTY MIDCAP 150": "OB79",
    "NIFTY SMLCAP 250": "OB88",
    "NIFTY SMALLCAP 250": "OB88",
    "NIFTY LARGEMIDCAP 250": "OB73",
    "NIFTY LARGE MIDCAP 250": "OB73",
    "NIFTY BANK": "OB60",
}

YAHOO_SYMBOLS = {
    "^NSEI":               ("OB48", "NIFTY 50"),
    "^BSESN":              ("OB117", "BSE SENSEX"),
    "^NSEBANK":            ("OB60", "NIFTY Bank"),
    "^NSMIDCP":            ("OB82", "NIFTY Next 50"),
    "^CNX100":             ("OB44", "NIFTY 100"),
    "^CRSLDX":             ("OB56", "NIFTY 500"),
    "NIFTYMIDCAP150.NS":   ("OB79", "NIFTY Midcap 150"),
    "NIFTYSMLCAP250.NS":   ("OB88", "NIFTY Smallcap 250"),
}

NSE_HOME = "https://www.nseindia.com"
NSE_ALL_INDICES = "https://www.nseindia.com/api/allIndices"
YAHOO_CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{}?range=2d&interval=1d"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


def _opener():
    ctx = ssl.create_default_context()
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(
        urllib.request.HTTPCookieProcessor(jar),
        urllib.request.HTTPSHandler(context=ctx),
    )
    opener.addheaders = [
        ("User-Agent", UA),
        ("Accept", "application/json, text/plain, */*"),
        ("Accept-Language", "en-US,en;q=0.9"),
    ]
    return opener


def fetch_nse():
    opener = _opener()
    opener.addheaders.append(("Referer", NSE_HOME + "/"))
    opener.open(NSE_HOME, timeout=TIMEOUT)
    resp = opener.open(NSE_ALL_INDICES, timeout=TIMEOUT)
    return json.loads(resp.read())


def parse_nse(data):
    lookup = {k.upper(): v for k, v in NSE_TO_CODE.items()}
    indices: dict[str, dict] = {}
    as_of = None
    for entry in data.get("data", []):
        name = (entry.get("index") or entry.get("indexSymbol") or "").strip()
        code = lookup.get(name.upper())
        if not code:
            continue
        value = entry.get("last")
        if not isinstance(value, (int, float)) or value <= 0:
            continue
        indices[code] = {
            "name": name,
            "value": round(value, 2),
            "previousClose": round(entry["previousClose"], 2) if isinstance(entry.get("previousClose"), (int, float)) else None,
            "change": round(entry["variation"], 2) if isinstance(entry.get("variation"), (int, float)) else None,
            "percentChange": round(entry["percentChange"], 2) if isinstance(entry.get("percentChange"), (int, float)) else None,
        }
        if not as_of:
            as_of = entry.get("timeVal") or entry.get("timestamp")
    return indices, as_of


def fetch_yahoo():
    """Fetch each index individually from Yahoo Finance's v8 chart endpoint."""
    opener = _opener()
    indices: dict[str, dict] = {}
    for symbol, (code, name) in YAHOO_SYMBOLS.items():
        try:
            url = YAHOO_CHART.format(urllib.request.quote(symbol, safe=""))
            resp = opener.open(url, timeout=TIMEOUT)
            body = json.loads(resp.read())
            meta = body["chart"]["result"][0]["meta"]
            value = meta.get("regularMarketPrice")
            prev = meta.get("chartPreviousClose") or meta.get("previousClose")
            if not isinstance(value, (int, float)) or value <= 0:
                continue
            change = round(value - prev, 2) if isinstance(prev, (int, float)) else None
            pct = round((value - prev) / prev * 100, 2) if isinstance(prev, (int, float)) and prev > 0 else None
            indices[code] = {
                "name": name,
                "value": round(value, 2),
                "previousClose": round(prev, 2) if prev else None,
                "change": change,
                "percentChange": pct,
            }
        except Exception:
            pass
    return indices


def main() -> int:
    indices = {}
    source = "nse"
    as_of = None

    try:
        data = fetch_nse()
        indices, as_of = parse_nse(data)
    except Exception:
        pass

    if len(indices) < 5:
        try:
            yahoo = fetch_yahoo()
            if len(yahoo) > len(indices):
                indices = yahoo
                source = "yahoo"
                as_of = None
        except Exception:
            pass

    sys.stdout.write(json.dumps({"indices": indices, "asOf": as_of, "source": source}, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
