"""category_picks (v2.6): the best fund of a category, suggested when every fund of a kind the client holds is weak."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from peer_stats_api import category_picks  # noqa: E402

G = "Direct|Debt|Corporate Bond Fund"
SCHEMES = {str(c): {"schemeCode": c, "schemeName": f"Fund {c}", "category": "Corporate Bond Fund"} for c in (1, 2, 3, 4)}


class CategoryPicks(unittest.TestCase):
    def test_top_quarter_first_then_returns(self):
        funds = {
            "1": {"group": G, "r3y": 8.0, "r5y": 7.5, "quartile3y": 2},   # highest return, but not top quarter
            "2": {"group": G, "r3y": 7.6, "r5y": 7.0, "quartile3y": 1},
            "3": {"group": G, "r3y": 7.4, "r5y": 7.1, "quartile3y": 1},
            "4": {"group": "Direct|Debt|Gilt Fund", "r3y": 9.0, "r5y": 8.0, "quartile3y": 1},   # another group
        }
        pick = category_picks(funds, SCHEMES, {G})[G]
        self.assertEqual((pick["code"], pick["name"], pick["category"]), (2, "Fund 2", "Corporate Bond Fund"))
        self.assertEqual(set(category_picks(funds, SCHEMES, {G})), {G})   # only the groups asked for

    def test_needs_a_listed_scheme_and_a_3y_return(self):
        funds = {"1": {"group": G, "r3y": None, "r5y": 9.0, "quartile3y": 1}, "9": {"group": G, "r3y": 9.0, "quartile3y": 1}}
        self.assertEqual(category_picks(funds, SCHEMES, {G}), {})

    def test_a_5_year_record_comes_first(self):
        funds = {"1": {"group": G, "r3y": 9.0, "r5y": None, "quartile3y": 1}, "2": {"group": G, "r3y": 6.0, "r5y": 6.5, "quartile3y": 1}}
        self.assertEqual(category_picks(funds, SCHEMES, {G})[G]["code"], 2)
        self.assertEqual(category_picks({"1": funds["1"]}, SCHEMES, {G})[G]["code"], 1)   # none has 5 years: the best on 3Y


if __name__ == "__main__":
    unittest.main()
