"""Download public datasets (raw data is NEVER committed). Usage: python -m data.download batadal"""
import sys, urllib.request
from pathlib import Path
RAW = Path(__file__).parent / "raw"
BATADAL = ["BATADAL_dataset03.csv", "BATADAL_dataset04.csv", "BATADAL_test_dataset.csv"]


def batadal():
    d = RAW / "batadal"; d.mkdir(parents=True, exist_ok=True)
    for f in BATADAL:
        if not (d / f).exists(): urllib.request.urlretrieve(f"https://www.batadal.net/data/{f}", d / f)
        print("ok", d / f)


if __name__ == "__main__":
    {"batadal": batadal}[sys.argv[1]]()
