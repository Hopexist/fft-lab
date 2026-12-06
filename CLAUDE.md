# fft-lab: working rules
- The full spec is FFT_PROJECT_PROMPT.md. Read the relevant phase before starting one.
- No FFT library calls inside python/fftlab/ or web/src/fft/. numpy.fft, scipy.fft, pyfftw and fft.js are allowed only in tests and benchmarks.
- Accuracy: match numpy within 1e-10 relative error (whole-vector norm, divisor floored at 1).
- Work one phase at a time. Show a plan, wait for my "go", commit after each step, and stop at the end of the phase with a report.
- Small, clear commits (e.g. "feat(fft): add radix-5 butterfly").
- Never push, and never change the git identity unless I ask.
- Don't fake or estimate benchmark numbers. Report only what you measured.
