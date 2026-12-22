"""Accurate roots of unity: exp(-2*pi*i*k/n) for integer k, via an exact octant reduction.

Why not np.exp(-2j*pi*k/n)
--------------------------
That rounds the angle 2*pi*k/n first, and the absolute error of a rounded angle
grows with the angle: near 2*pi it is several units of roundoff, and cos and sin
carry it straight into the twiddle. Measured against mpmath, the worst twiddle
was off by 6-10 eps, and fftlab's forward error ended up 1.5x numpy's
(docs/ALGORITHMS.md, benchmarks/twiddle_check.py).

The reduction
-------------
Write the angle as (pi/4) * (8k/n). The octant o = floor(8k/n) and the
remainder r = 8k - o*n are exact integers, so the angle within the octant is
known exactly: (pi/4) * r/n in even octants, (pi/4) * (n - r)/n in odd ones
(measured from the octant's far edge). That angle phi lies in [0, pi/4], where
its rounding error is smallest and cos/sin are most accurate. The symmetries

    o:        0    1    2    3    4    5    6    7
    cos(t):   c    s   -s   -c   -c   -s    s    c
    sin(t):   s    c    c    s   -s   -c   -c   -s

with c = cos(phi), s = sin(phi) rebuild every other angle without new rounding.
Each component is then within about 1 ulp of exact (worst case measured: 1.41
eps in magnitude, vs 6-10 eps before), though not always correctly rounded.
"""

import numpy as np
from numpy.typing import ArrayLike

# Per octant: does cos(t) come from sin(phi)? And the signs of cos(t), sin(t).
_SWAP = np.array([False, True, True, False, False, True, True, False])
_COS_SIGN = np.array([1.0, 1.0, -1.0, -1.0, -1.0, -1.0, 1.0, 1.0])
_SIN_SIGN = np.array([1.0, 1.0, 1.0, 1.0, -1.0, -1.0, -1.0, -1.0])


def unit_root(k: ArrayLike, n: int) -> np.ndarray:
    """exp(-2*pi*i*k/n) for integer k (any shape, any sign) as complex128."""
    a = np.asarray(k, dtype=np.int64) % n
    o, r = np.divmod(8 * a, n)
    num = np.where(o % 2 == 0, r, n - r)
    phi = (np.pi * num) / (4 * n)
    # At phi = pi/4 exactly, cos and sin of the rounded pi/4 can differ by an ulp: use sqrt(1/2).
    edge = num == n
    c = np.where(edge, np.sqrt(0.5), np.cos(phi))
    s = np.where(edge, np.sqrt(0.5), np.sin(phi))
    swap = _SWAP[o]
    cos_t = _COS_SIGN[o] * np.where(swap, s, c)
    sin_t = _SIN_SIGN[o] * np.where(swap, c, s)
    return cos_t - 1j * sin_t
