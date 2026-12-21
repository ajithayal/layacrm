"""Synthetic equipment sheet cases only. Never read a real machine register here."""

import csv
import json
from pathlib import Path
import tempfile
import unittest
from .it_sheet import HEADER, analyze


class SheetTests(unittest.TestCase):
    def load(self, rows, encoding="utf-8-sig"):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "register.csv"
            with path.open("w", newline="", encoding=encoding) as f:
                writer = csv.writer(f)
                writer.writerow(HEADER)
                writer.writerows(rows)
            return analyze(path)

    def row(self, status="LIVE", tag="D1", serial="ABC1", name="Testperson A"):
        row = [""] * len(HEADER)
        row[:14] = [
            tag,
            "1",
            "old-" + tag,
            serial,
            "Laptop",
            status,
            "Working",
            name,
            "CHENNAI",
            "LT_GF",
            "SUPPORT",
            "Support",
            "Manufacturer",
            "Model",
        ]
        row[26:30] = ["sentinel1", "sentinel2", "Administrator", "sentinel3"]
        return row

    def test_excluded_fields(self):
        row = self.row()
        row[7] = "Testperson\xa0 A"
        data, summary = self.load([row, HEADER, [""] * 33], encoding="cp1252")
        self.assertNotIn("sentinel", json.dumps([data, summary]))
        self.assertEqual(data[0]["employee"], "Testperson A")
        self.assertEqual(summary["counts"]["headers"], 2)
        self.assertEqual(summary["counts"]["blank"], 1)

    def test_custody(self):
        for status, stage in [
            ("STOCK", "In stock"),
            ("STOCK (Battery Issue)", "Stock fault"),
            ("STOCK_FAULT (Z Key issue)", "Stock fault"),
            ("SOLD", "Retired"),
            ("SCRAP", "Retired"),
        ]:
            data, _ = self.load([self.row(status)])
            self.assertEqual(data[0]["stage"], stage)
            self.assertFalse(data[0]["employee"])
        for name in ("Alex (CUSTODIAN)", "Someone_TEST_DT", "STOCK", "NA", "SALES", ""):
            self.assertFalse(self.load([self.row(name=name)])[0][0]["employee"])

    def test_preserve_archive(self):
        row = self.row()
        data, summary = self.load([row, self.row("SCRAP", serial="ABC2")])
        self.assertEqual([r["asset"]["tag"] for r in data], ["D1", "SCRAP-ABC2"])
        self.assertEqual(summary["duplicates"]["legacy"], 1)
        self.assertRaises(ValueError, self.load, [row, row])

    def test_hardware(self):
        row = self.row("LIVE (FAN NOISE ISSUE)")
        row[14] = "YES - Wireless Mouse (S/N: ABC123)"
        row[23] = "Yes"
        row[16] = row[17] = "01:02:03:04:05:06"
        data, summary = self.load([row])
        self.assertEqual(summary["duplicates"]["mac"], 1)
        self.assertEqual(data[0]["asset"]["lan"], "")
        self.assertEqual(data[0]["asset"]["issue"], "FAN NOISE ISSUE")
        self.assertEqual([p["kind"] for p in data[0]["parts"]], ["Mouse", "Bag"])
        self.assertEqual(data[0]["parts"][0]["serial"], "ABC123")
        row[14] = "No (Personal Mouse)"
        row[23] = "NA"
        self.assertFalse(self.load([row])[0][0]["parts"])

    def test_malformed(self):
        self.assertRaises(ValueError, self.load, [self.row()[:-1]])
        self.assertRaises(ValueError, self.load, [self.row(status="MISSING")])
