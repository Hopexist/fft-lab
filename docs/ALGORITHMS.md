# Algorithms

How each transform in `fftlab` works, in the order the code builds on them. The Python modules under `python/fftlab/` carry the same derivations in their docstrings, next to the code. The TypeScript port in `web/src/fft/` follows the same structure.

Notation: `W_N = exp(-2πi/N)`. Indices run from 0 to N−1.

## The DFT

The N-point discrete Fourier transform of `x[0..N-1]` is

```
X[k] = Σ_n x[n] · W_N^(n·k),        k = 0 … N−1
```

and the inverse is `x[n] = (1/N) Σ_k X[k] · W_N^(−n·k)`. That is the numpy convention: the forward transform is unscaled and the inverse divides by N. Computed directly it is a matrix–vector product, N² complex multiply-adds (`naive_dft.py`). The rest of this page is about doing the same thing in O(N log N).

Two facts do all the work:

- `W_N^N = 1`, so exponents can be reduced mod N. `naive_dft.py` builds the matrix from `(n·k) mod N` for that reason: the exponent stays small, so each twiddle is rounded once and accurately.
- `W_N^2 = W_{N/2}` and `W_N^(N/2) = −1`.

## Cooley–Tukey, radix 2

For N a power of 2, split the sum into even and odd samples:

```
X[k] = Σ_m x[2m] W_N^(2mk)  +  W_N^k · Σ_m x[2m+1] W_N^(2mk)
     = E[k] + W_N^k · O[k]
```

E and O are N/2-point DFTs (because `W_N^2 = W_{N/2}`), so they repeat with period N/2. Since `W_N^(k+N/2) = −W_N^k`, one product `t = W_N^k · O[k]` gives two outputs:

```
X[k]       = E[k] + t
X[k + N/2] = E[k] − t          k = 0 … N/2 − 1
```

That pair is the **butterfly**, and the `W_N^k` are the **twiddle factors**. Recursing down to length 1, where the DFT is the identity, gives log₂N levels of N/2 butterflies each: (N/2)·log₂N complex multiplies instead of N².

`radix2.fft_recursive` is that recursion, written as in a textbook. `Radix2Plan` is the iterative version the rest of the library uses: it precomputes the twiddles `W_N^k` for `k < N/2` once per plan, and each stage reads them with a stride.

### Bit reversal

Splitting even/odd at every level scrambles the order of the length-1 leaves. Sample `x[n]` ends up at the index you get by reversing n's log₂N bits. For N = 8, `1 = 001` goes to `100 = 4`. The iterative algorithm undoes the recursion bottom-up: it first permutes the input into bit-reversed order (a precomputed table), then runs log₂N in-place stages. Stage s combines adjacent blocks of size 2^(s−1) into blocks of size 2^s. The Explainer tab on the website draws this network for N = 8 and N = 16.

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

## Bluestein: any N, including primes

A radix-p stage costs O(p) per output, so a length with a large prime factor (N = 10007, say) gets no benefit from Cooley–Tukey. Bluestein's algorithm turns the DFT into a convolution, and a convolution of any length can be done with power-of-2 FFTs. It rests on one identity:

```
n·k = (n² + k² − (k − n)²) / 2
```

With the chirp `c[n] = exp(−iπ n²/N)`, this gives `W_N^(n·k) = c[n] · c[k] · conj(c[k − n])`, so

```
X[k] = c[k] · Σ_n (x[n]·c[n]) · conj(c[k − n])  =  c[k] · (a ∗ b)[k]
       with a[n] = x[n]·c[n],  b[m] = conj(c[m])
```

That is a linear convolution over lags −(N−1) … N−1. Zero-pad `a` to a power of 2 M ≥ 2N − 1 and wrap b's negative lags to the end (`b[M − m] = b[m]`). The circular convolution of length M then equals the linear one on the outputs we keep:

```
a ∗ b = ifft_M( fft_M(a) · fft_M(b) )
```

`fft_M(b)` depends only on N, so the plan computes it once. Each call costs two M-point FFTs plus O(N) chirp multiplies.

Two details matter in practice:

- **Chirp precision.** `n²` overflows the precision of a float phase long before it overflows an integer. The chirp has period 2N in n², so the plan reduces `n² mod 2N` in integers before taking the exponential.
- **The padding cliff.** M is the next power of 2 at or above 2N − 1, so N = 65,537 pads to M = 262,144, about 4× the work of N = 65,536 (docs/BENCHMARKS.md has the measured cost).

The planner sends N to Bluestein when its largest prime factor is above 13 (`DEFAULT_BLUESTEIN_THRESHOLD`). Smaller primes use generic radix-p stages.

## Real-input FFT

A real signal's spectrum is Hermitian, `X[N−k] = conj(X[k])`, so bins 0 … N/2 hold everything. `rfft` returns those N/2 + 1 bins and computes them with one N/2-point complex FFT instead of an N-point one.

For even N with h = N/2, pack the even and odd samples into one complex sequence:

```
z[n] = x[2n] + i·x[2n+1],       Z = FFT_h(z) = E + i·O
```

E and O are the h-point DFTs of the real even and odd samples, so each is Hermitian, and that separates them:

```
E[k] = (Z[k] + conj(Z[h−k])) / 2
O[k] = (Z[k] − conj(Z[h−k])) / (2i)         (Z[h] means Z[0])
X[k] = E[k] + W_N^k · O[k],                  k = 0 … h
```

The last line is the radix-2 butterfly again. `irfft` runs the steps in reverse: rebuild E and O from X, form `Z = E + i·O`, inverse-FFT it, and unpack the real and imaginary parts into even and odd samples. Odd N has no equal even/odd split, so it falls back to a full N-point complex FFT and keeps the first N//2 + 1 bins.

## STFT, windows and COLA

The spectrogram is a short-time Fourier transform. Cut the signal into frames of `frame_len` samples, one every `hop` samples, multiply each frame by a window w, and take its rfft:

```
X[m, k] = Σ_n  w[n] · x[m·hop + n] · W_frame_len^(k·n)
```

Bin k is frequency `k · fs / frame_len`. Frame m is centred at `m · hop / fs` (the signal is padded by frame_len/2 on both sides). A longer frame gives finer frequency resolution and coarser time resolution.

**Windows.** Hann, Hamming and Blackman are generalized cosine windows, `w[k] = Σ_j (−1)^j a_j cos(2π j k / M)`. They trade main-lobe width (resolution) against side-lobe level (leakage): Hann goes to zero at the edges, Hamming cancels the first side lobe, and Blackman's third term buys far lower side lobes for a wider main lobe. The rectangular window has the narrowest main lobe and the worst leakage. The Explainer's leakage demo makes this visible. A quiet tone at 175 Hz sits next to a loud one at 126.9 Hz, which falls between bins: under the rectangular window the leakage buries the quiet tone, and under Hann it stands about 15 dB clear.

For spectral analysis the window is *periodic* (M = n): the symmetric window of length n + 1 with its last sample dropped.

**COLA.** Inverting the STFT means irfft-ing each frame and overlap-adding. That gives `x[t] · Σ_m w[t − m·hop]`. If the window sum is the same constant for every t, the window and hop satisfy **constant overlap-add** (COLA), and dividing by the constant recovers x. Periodic Hann at 50% or 75% overlap and Hamming at 50% are COLA. `istft` checks COLA first (`check_cola`) and refuses settings that fail it. At the edges, where fewer frames overlap, it divides by the actual window sum rather than the constant.

## Numerical error growth

Every FFT output is a sum of N products, each of which has gone through a chain of roundings. Theory gives the bounds, with ε = 2⁻⁵³ ≈ 1.1·10⁻¹⁶, the float64 unit roundoff:

- **Cooley–Tukey:** each output passes through log₂N butterfly stages. The worst-case relative error is O(ε·log₂N). Rounding errors are close to independent random variables, so the RMS error grows like ε·√log₂N.
- **Naive DFT, summed left to right:** each output is a running sum of N terms. The worst case is O(ε·N) and the RMS case is ε·√N.

Both assume accurate twiddles. A twiddle that is off by δ adds δ to every output it touches. So every plan in fftlab computes each twiddle directly from its integer exponent, never by repeated multiplication, and uses an exact octant reduction to do it (see the twiddle bullet below).

`python/benchmarks/error_growth.py` measures this. The reference is the same transform in 40-digit mpmath: a recursive radix-2 for powers of 2, and the direct O(N²) sum for primes. Each point is the RMS of `‖X − X_ref‖ / ‖X_ref‖` over four random complex inputs (one for N ≥ 2¹³). The difference is taken in mpmath, so the reference is never rounded to float64.

![Rounding error vs N](img/error_growth.png)

What the measurement shows (numbers from `python/benchmarks/results/error_growth.json`, with the octant-reduced twiddles described below):

| N | fftlab (Stockham) | fftlab radix-2 | numpy.fft | naive, BLAS | naive, sequential |
|---|---|---|---|---|---|
| 16 | 8.2e-17 | 9.5e-17 | 8.5e-17 | 1.0e-16 | 1.3e-16 |
| 1024 | 1.9e-16 | 2.1e-16 | 2.2e-16 | 7.7e-16 | 1.1e-15 |
| 4096 | 2.2e-16 | 2.3e-16 | 2.5e-16 | 7.6e-16 | 2.1e-15 |
| 65536 | 2.6e-16 | 2.7e-16 | 3.1e-16 | – | – |

- **The FFTs grow like ε·√log₂N.** At 2¹⁶ the error is 2.6·10⁻¹⁶, about 0.6 × ε·√log₂N, or 2.3 units of roundoff. The guide line in the plot has coefficient 1 and is not fitted.
- **Radix-2 is about 7–9% worse than Stockham.** Stockham does most of the work in radix-4 stages: half as many stages, so fewer roundings per output.
- **fftlab is now more accurate than numpy (pocketfft) at every N from 16 up, and equal at 4 and 8: 2.6 vs 3.1·10⁻¹⁶ at 2¹⁶.** Until this change it was 1.5× *less* accurate, and the twiddles were the whole reason. The old code computed `np.exp(-2j·π·m/size)` (`Math.cos`/`Math.sin` of the same angle in TypeScript). That rounds the angle first, and the absolute error of a rounded angle grows with the angle. Against mpmath, the old twiddles had RMS error 1.03 ε and worst case 5.9 ε, and half were not correctly rounded.

  The fix (`python/fftlab/twiddles.py`, `twiddle()` in `web/src/fft/util.ts`) splits 8m = o·size + r exactly in integers. Only the angle inside one octant, φ = (π/4)·r/size (or (π/4)·(size − r)/size in odd octants), is rounded, and φ lies in [0, π/4]. Every other angle comes from cos φ and sin φ by sign and swap symmetries, which add no rounding. At φ = π/4 exactly, the code uses √½ directly. The new twiddles have RMS error 0.40 ε and worst case 1.41 ε, i.e. at most 1 ulp per component. 72% are correctly rounded, not all of them, because cos and sin round once more themselves.

  Measured on the same inputs, with `python/benchmarks/twiddle_check.py` for the last column:

  | N | fftlab, old twiddles | fftlab, octant twiddles | fftlab, exact twiddles | numpy.fft |
  |---|---|---|---|---|
  | 2⁸ | 2.5e-16 | 1.7e-16 | 1.7e-16 | 1.8e-16 |
  | 2¹² | 3.7e-16 | 2.2e-16 | 2.1e-16 | 2.4e-16 |
  | 2¹⁶ | 4.7e-16 | 2.6e-16 | 2.5e-16 | 3.1e-16 |

  The octant twiddles get within 3% of exact ones. Building them costs more plan time: the 2¹⁶ complex plan went from about 6–7 ms to 8–10 ms in Python, and from about 3.2 to 5.6 ms in TypeScript. Execution time is unchanged.
- **The sequential naive DFT grows like √N**, as the theory says. From N = 1024 to 4096, √N doubles and so does the error (1.1 → 2.1·10⁻¹⁵), about 10× the FFT's error at that size.
- **The naive DFT as fftlab actually computes it does not.** `naive_dft.dft` is one matrix product, and the BLAS kernel behind it sums in blocks with several partial accumulators. Its error levels off near 7.6·10⁻¹⁶ from N = 1024. Summation order, not just the algorithm, sets the error. The O(N) bound is a worst case for one particular order.
- **Bluestein costs accuracy.** Prime N from 17 to 2053 measure 2.2–4.3·10⁻¹⁶ (5·10⁻¹⁶ to 1·10⁻¹⁵ with the old twiddles), 1.7–2.7× the Stockham error at a similar N. Each output goes through a chirp multiply, two FFTs of size M ≥ 2N, the kernel multiply and a second chirp, so it collects more roundings.
- **The round trip `ifft(fft(x))`** also grows like ε·√log₂N, reaching 4.1·10⁻¹⁶ at N = 2²⁰ (5.1·10⁻¹⁶ with the old twiddles).

Every point is at least five orders of magnitude inside the project's 1e-10 tolerance against numpy.
