r"""Mixed-radix Cooley-Tukey FFT for any N, using the Stockham autosort scheme.

The split
---------
If N = p * m, the DFT of x splits into p interleaved length-m DFTs (of
x[s], x[s+p], x[s+2p], ... for s = 0..p-1), combined by twiddle factors and
length-p DFTs. Radix-2 is the case p = 2. Applied repeatedly with
N = p0 * p1 * ... * p_{S-1}, this gives S stages.

Stockham, decimation in time
----------------------------
The state before each stage is a 2-D array A of shape (L, r) with L * r = N:

    A[k, j] = length-L DFT of the strided subsequence x[j], x[j + r], x[j + 2r], ...

It starts as L = 1, r = N (A[0, j] = x[j]: a length-1 DFT is the sample) and
ends as L = N, r = 1, where A[:, 0] is the answer.

A stage with radix p merges p of those subsequences into one with a stride
r' = r / p and length L' = p * L. Subsequence j' at stride r' interleaves the
stride-r subsequences j' + r'*s for s = 0..p-1, so with k' = k + L*t:

    A'[k + L*t, j'] = sum_s  W_p^(s*t) * ( W_{L'}^(s*k) * A[k, j' + r'*s] )
                             \-butterfly-/  \--------- twiddle -----------/

In array terms: view A as shape (L, p, r'), multiply by the twiddles
W_{L'}^(s*k), run a length-p DFT (the butterfly) along the middle axis, and
write output t into block t of a second buffer viewed as (p, L, r'). That
buffer, read as (L', r'), is already the next state. Writing to a second
buffer is what sorts the output for free ("autosort"), so no digit-reversal
permutation is needed, unlike the in-place radix-2 code.

Butterflies for p = 2, 3, 4, 5 are written out by hand using the symmetries
of W_p; any other p uses a p x p DFT matrix.

Only the forward transform is implemented; the inverse uses
ifft(X) = conj(fft(conj(X))) / N, so there is one set of signs to get right.
"""

import math

import numpy as np

from fftlab.bluestein import BluesteinPlan
from fftlab.planner import DEFAULT_BLUESTEIN_THRESHOLD, factorize
from fftlab.planner import plan as plan_spec
from fftlab.radix2 import _as_complex_vector

# Forward butterflies: out[t] = sum_s W_p^(s*t) * b[:, s] with W_p = exp(-2*pi*i/p).
# b has shape (L, p, r); out has shape (p, L, r).


def _butterfly2(b, out):
    out[0] = b[:, 0] + b[:, 1]
    out[1] = b[:, 0] - b[:, 1]


def _butterfly3(b, out):
    # W_3 = -1/2 - i*sqrt(3)/2, and W_3^2 is its conjugate.
    b0, b1, b2 = b[:, 0], b[:, 1], b[:, 2]
    s = b1 + b2
    mid = b0 - 0.5 * s
    rot = (-1j * math.sqrt(3) / 2) * (b1 - b2)
    out[0] = b0 + s
    out[1] = mid + rot
    out[2] = mid - rot


def _butterfly4(b, out):
    # W_4 = -i, so the only "multiply" is a swap of real and imaginary parts.
    b0, b1, b2, b3 = b[:, 0], b[:, 1], b[:, 2], b[:, 3]
    a0, a1 = b0 + b2, b0 - b2
    c0, c1 = b1 + b3, -1j * (b1 - b3)
    out[0] = a0 + c0
    out[1] = a1 + c1
    out[2] = a0 - c0
    out[3] = a1 - c1


_C1, _C2 = math.cos(2 * math.pi / 5), math.cos(4 * math.pi / 5)
_S1, _S2 = math.sin(2 * math.pi / 5), math.sin(4 * math.pi / 5)


def _butterfly5(b, out):
    # Pair inputs symmetrically: W^4 = conj(W) and W^3 = conj(W^2), so outputs
    # t and 5-t share a real part and have opposite imaginary parts.
    b0, b1, b2, b3, b4 = b[:, 0], b[:, 1], b[:, 2], b[:, 3], b[:, 4]
    a1, a2 = b1 + b4, b2 + b3
    d1, d2 = b1 - b4, b2 - b3
    r1 = b0 + _C1 * a1 + _C2 * a2
    r2 = b0 + _C2 * a1 + _C1 * a2
    i1 = 1j * (_S1 * d1 + _S2 * d2)
    i2 = 1j * (_S2 * d1 - _S1 * d2)
    out[0] = b0 + a1 + a2
    out[1] = r1 - i1
    out[4] = r1 + i1
    out[2] = r2 - i2
    out[3] = r2 + i2


_BUTTERFLIES = {2: _butterfly2, 3: _butterfly3, 4: _butterfly4, 5: _butterfly5}


class MixedRadixPlan:
    """Precomputed stages for a mixed-radix FFT of length n.

    Each stage stores its radix p, the sizes L and r' from the module
    docstring, its twiddles W_{pL}^(s*k) with shape (L, p, 1), and, for radices
    without a hand-written butterfly, the p x p DFT matrix.
    """

    def __init__(self, n: int, radices=None):
        radices = factorize(n) if radices is None else list(radices)
        if math.prod(radices) != n:
            raise ValueError(f"radices {radices} do not multiply to {n}")
        self.n = n
        self.radices = tuple(radices)
        self.stages = []
        L, r = 1, n
        for p in radices:
            r //= p
            size = p * L
            sk = np.arange(L)[:, None] * np.arange(p)[None, :]
            # (s*k) mod size keeps exponents small so large products don't lose phase.
            tw = np.exp(-2j * np.pi * (sk % size) / size)[:, :, None] if L > 1 else None
            mat = None
            if p not in _BUTTERFLIES:
                ts = np.outer(np.arange(p), np.arange(p)) % p
                mat = np.exp(-2j * np.pi * ts / p)
            self.stages.append((p, L, r, tw, mat))
            L = size

    def __repr__(self) -> str:
        return f"MixedRadixPlan(N={self.n} → {list(self.radices)})"

    def execute(self, a, inverse: bool = False) -> np.ndarray:
        """Return the DFT (or inverse DFT, scaled by 1/N) of ``a`` as a new array."""
        a = np.asarray(a, dtype=np.complex128)
        if a.shape != (self.n,):
            raise ValueError(f"expected a 1-D array of length {self.n}, got shape {a.shape}")
        if inverse:
            return self.execute(a.conj()).conj() / self.n

        src = a.copy()
        dst = np.empty_like(src)
        for p, L, r, tw, mat in self.stages:
            b = src.reshape(L, p, r)
            if tw is not None:
                b = b * tw
            out = dst.reshape(p, L, r)
            if mat is None:
                _BUTTERFLIES[p](b, out)
            else:
                out[:] = np.tensordot(mat, b.transpose(1, 0, 2), axes=1)
            src, dst = dst, src
        return src


def make_plan(n: int, bluestein_threshold: float = DEFAULT_BLUESTEIN_THRESHOLD):
    """Build the plan the planner chooses for length n: mixed-radix or Bluestein."""
    spec = plan_spec(n, bluestein_threshold)
    if spec.use_bluestein:
        return BluesteinPlan(n)
    return MixedRadixPlan(n, spec.radices)


def fft(x, plan=None) -> np.ndarray:
    """Forward FFT of any length N >= 1."""
    a = _as_complex_vector(x)
    if plan is None:
        plan = make_plan(a.size)
    return plan.execute(a)


def ifft(X, plan=None) -> np.ndarray:
    """Inverse FFT of any length N >= 1, scaled by 1/N."""
    a = _as_complex_vector(X)
    if plan is None:
        plan = make_plan(a.size)
    return plan.execute(a, inverse=True)
