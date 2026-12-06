# Algorithms

> Draft. The full write-up (DFT definition, Cooley–Tukey derivation, bit reversal, Bluestein, real-FFT packing, STFT/COLA, error growth) lands in Phase 7. The derivations currently live in the module docstrings under `python/fftlab/`.

## Mixed-radix FFT: why Stockham

For lengths that aren't powers of 2, `fftlab` factors N into radices (planner: 4 first, then 2, 3, 5, then larger primes) and runs one Cooley–Tukey stage per radix. There were two standard ways to organize those stages.

| | Stockham autosort (chosen) | Recursive DIT |
|---|---|---|
| Output order | Sorted by construction, no digit-reversal pass | Sorted by the recursion |
| Memory | Two buffers, swapped every stage | New arrays at every recursion level |
| NumPy | One reshape + one butterfly over all blocks per stage | Vectorizes per level, but pays recursion and concatenation overhead |
| Readability | Index bookkeeping takes a paragraph to explain | Reads like the textbook even/odd split |
| Porting (TypeScript, WASM, GPU) | Already a flat loop over stages | Has to be rewritten iteratively |

**Choice: Stockham.** For mixed radices, the in-place alternative needs a *digit*-reversal permutation whose table depends on the whole radix list, which is easy to get wrong. Stockham avoids it by writing each stage into a second buffer in already-sorted order. Each stage is also exactly the loop nest the TypeScript port (Phase 4) needs. The readability cost is covered by the docstring in `mixed_radix.py` and by the recursive radix-2 in `radix2.py`, which remains the teaching version.

### How one stage works

The state before a stage is an array `A` of shape `(L, r)` with `L·r = N`, where

```
A[k, j] = length-L DFT of the strided subsequence x[j], x[j + r], x[j + 2r], …
```

It starts at `L = 1, r = N` (each sample is its own length-1 DFT) and ends at `L = N, r = 1`, where `A[:, 0]` is the spectrum.

A radix-`p` stage sets `r' = r/p`, `L' = pL` and computes, with `k' = k + L·t`:

```
A'[k + L·t, j'] = Σ_s  W_p^(s·t) · ( W_{L'}^(s·k) · A[k, j' + r'·s] )
                       └butterfly┘   └──────────── twiddle ───────────┘
```

In NumPy terms, view `A` as `(L, p, r')`, multiply by the twiddles `W_{L'}^(s·k)` (precomputed per stage in the plan), run a length-`p` DFT along the middle axis, and write output `t` into block `t` of the other buffer viewed as `(p, L, r')`. Read as `(L', r')`, that buffer is the next state.

Radix 2, 3, 4 and 5 have hand-written butterflies that use the symmetries of `W_p`. Any other prime uses a `p × p` DFT matrix. Primes above 13 (configurable) are routed to Bluestein instead, because a generic butterfly costs O(p) per output.

Only the forward transform is implemented. The inverse is `ifft(X) = conj(fft(conj(X))) / N`, so there is a single set of butterfly signs to get right.
