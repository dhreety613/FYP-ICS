"""BATADAL (water distribution, C-Town) -> process_schema: ts, <tag columns>, mode, label, attack_class.
dataset03: ~1 yr normal (hourly); dataset04: ~6 months with labelled attacks (ATT_FLAG=1)."""
import pandas as pd
from pathlib import Path
RAW = Path(__file__).resolve().parents[1] / "raw" / "batadal"


def load(name: str) -> pd.DataFrame:
    df = pd.read_csv(RAW / name, skipinitialspace=True)
    df.columns = [c.strip() for c in df.columns]
    df = df.rename(columns={"DATETIME": "ts"})
    df["ts"] = pd.to_datetime(df["ts"], format="%d/%m/%y %H", errors="coerce")
    flag = df["ATT_FLAG"] if "ATT_FLAG" in df else pd.Series(0, index=df.index)
    df["label"] = (flag == 1).astype(int)
    df["attack_class"] = df["label"].map({0: "normal", 1: "attack"})
    df["mode"] = 0                     # BATADAL has no operating-mode annotation
    return df.drop(columns=["ATT_FLAG"], errors="ignore")


def tag_cols(df): return [c for c in df.columns if c not in ("ts", "label", "attack_class", "mode")]
