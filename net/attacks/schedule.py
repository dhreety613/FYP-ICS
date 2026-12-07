from __future__ import annotations
from dataclasses import dataclass
import numpy as np
from net.attacks.library import CORE_ATTACKS as ATTACKS


@dataclass(frozen=True)
class Episode:
    name: str
    variant: str
    start: int
    dur: int


def make_schedule(seed: int, variants=("naive", "adaptive"), lead: int = 400) -> tuple[list[Episode], int]:
    """All (class x variant) combos once, shuffled, random timings. Returns (episodes, duration)."""
    rng = np.random.default_rng(10_000 + seed)
    combos = [(n, v) for n in ATTACKS for v in variants]
    rng.shuffle(combos)
    t, eps = lead, []
    for n, v in combos:
        dur = int(rng.integers(70, 131))
        eps.append(Episode(n, v, t, dur))
        t += dur + int(rng.integers(70, 121))
    return eps, t
