"""Benchmark fftlab against numpy.fft, scipy.fft and FFTW (via pyfftw).

Run from python/:  python -m benchmarks.bench [--quick] [--runs 30] [--out PATH]

Methodology
-----------
- Every implementation is checked against numpy.fft once per size before it
  is timed; a wrong answer aborts the run.
- Execution time: a few warm-up calls, then `runs` samples (default 30) timed
  with time.perf_counter_ns. Each sample runs the call `inner` times, with
  `inner` chosen so a sample lasts at least MIN_SAMPLE_NS (timer resolution
  matters for tiny N). The reported time is the median sample / inner. The
  garbage collector is disabled while sampling.
- Plan time is measured separately: the median of up to PLAN_RUNS cold
  builds (fftlab's plan cache cleared, FFTW wisdom forgotten), stopping once
  PLAN_BUDGET_NS is spent; FFTW_MEASURE planning takes seconds at large N. numpy and scipy cache
  plans internally and expose no planning step, so they have no plan time.
- FFTW runs single-threaded with FFTW_MEASURE, and its timed call reuses the
  plan's own aligned input/output arrays. fftlab, numpy and scipy allocate
  their output on every call.
- MFLOPS uses the standard estimate 5 N log2 N / t for complex transforms and
  2.5 N log2 N / t for real-input transforms (as in benchFFT).
- Slowdown is time / time of FFTW for the same size and kind, or numpy if
  pyfftw is not installed.
"""

import argparse
import gc
import json
import math
import os
import platform
import subprocess
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from statistics import median

import numpy as np

import fftlab
from benchmarks.loop_radix2 import LoopRadix2Plan
from fftlab.radix2 import Radix2Plan

try:
    import scipy
    import scipy.fft
except ImportError:  # pragma: no cover - optional
    scipy = None
try:
    import pyfftw
    import pyfftw.builders
except ImportError:  # pragma: no cover - optional
    pyfftw = None

MIN_SAMPLE_NS = 200_000
WARMUP = 3
PLAN_RUNS = 5
PLAN_BUDGET_NS = 2_000_000_000
LOOP_MAX_N = 2**18  # the pure-Python baseline takes ~0.6 s per call at 2^18
RESULTS_DIR = Path(__file__).parent / "results"

SIZES = {
    "pow2": [2**p for p in range(4, 21)],
    "pow3": [3**p for p in range(3, 13)],
    "pow5": [5**p for p in range(2, 9)],
    "composite": [360, 1000, 1500, 4800, 10000, 48000, 100000],
    "prime": [17, 97, 1009, 8191, 65537, 131071],
    "2x_prime": [2 * 1009, 2 * 65537],
}
QUICK_SIZES = {
    "pow2": [2**4, 2**10, 2**16],
    "pow3": [3**7],
    "pow5": [5**5],
    "composite": [1000],
    "prime": [1009],
    "2x_prime": [2018],
}


def is_pow2(n: int) -> bool:
    return n & (n - 1) == 0


@dataclass
class Impl:
    """One FFT implementation to benchmark.

    make(x) does any planning and returns a zero-argument callable that runs
    the transform on x. reset() clears plan caches so make() is a cold build.
    """

    name: str
    kind: str  # "complex" or "real"
    make: Callable[[np.ndarray], Callable[[], object]]
    applies: Callable[[int], bool] = lambda n: True
    reset: Callable[[], None] | None = None  # None: no separate planning step
    route: Callable[[int], str] | None = None


def _fftlab(kind: str) -> Callable[[np.ndarray], Callable[[], object]]:
    def make(x: np.ndarray) -> Callable[[], object]:
        plan = fftlab.make_plan(x.size, kind)
        return lambda: plan.execute(x)

    return make


def _radix2(x: np.ndarray) -> Callable[[], object]:
    plan = Radix2Plan(x.size)
    return lambda: plan.execute(x)


def _loops(x: np.ndarray) -> Callable[[], object]:
    plan = LoopRadix2Plan(x.size)
    xl = x.tolist()
    return lambda: plan.execute(xl)


def _pyfftw(kind: str) -> Callable[[np.ndarray], Callable[[], object]]:
    builder = pyfftw.builders.fft if kind == "complex" else pyfftw.builders.rfft

    def make(x: np.ndarray) -> Callable[[], object]:
        obj = builder(x, threads=1, planner_effort="FFTW_MEASURE")
        obj(x)  # load x into the plan's internal input array (planning may clobber it)
        return obj

    return make


def build_impls() -> list[Impl]:
    route = lambda kind: lambda n: repr(fftlab.make_plan(n, kind))  # noqa: E731
    impls = [
        Impl(
            "fftlab",
            "complex",
            _fftlab("complex"),
            reset=fftlab.clear_plan_cache,
            route=route("complex"),
        ),
        Impl("fftlab-radix2", "complex", _radix2, applies=is_pow2, reset=lambda: None),
        Impl(
            "python-loops",
            "complex",
            _loops,
            applies=lambda n: is_pow2(n) and n <= LOOP_MAX_N,
            reset=lambda: None,
        ),
        Impl("numpy", "complex", lambda x: lambda: np.fft.fft(x)),
        Impl(
            "fftlab-rfft",
            "real",
            _fftlab("real"),
            reset=fftlab.clear_plan_cache,
            route=route("real"),
        ),
        Impl("numpy-rfft", "real", lambda x: lambda: np.fft.rfft(x)),
    ]
    if scipy is not None:
        impls += [
            Impl("scipy", "complex", lambda x: lambda: scipy.fft.fft(x)),
            Impl("scipy-rfft", "real", lambda x: lambda: scipy.fft.rfft(x)),
        ]
    if pyfftw is not None:
        impls += [
            Impl("fftw", "complex", _pyfftw("complex"), reset=pyfftw.forget_wisdom),
            Impl("fftw-rfft", "real", _pyfftw("real"), reset=pyfftw.forget_wisdom),
        ]
    return impls


def rel_err(got: np.ndarray, want: np.ndarray) -> float:
    return float(np.linalg.norm(got - want) / max(np.linalg.norm(want), 1.0))


def time_exec(run: Callable[[], object], runs: int) -> tuple[float, float, int]:
    """Median and min nanoseconds per call, and the inner-loop count used."""
    for _ in range(WARMUP):
        run()
    t0 = time.perf_counter_ns()
    run()
    one = max(time.perf_counter_ns() - t0, 1)
    inner = max(1, MIN_SAMPLE_NS // one)
    samples = []
    gc.disable()
    try:
        for _ in range(runs):
            t0 = time.perf_counter_ns()
            for _ in range(inner):
                run()
            samples.append((time.perf_counter_ns() - t0) / inner)
    finally:
        gc.enable()
    return median(samples), min(samples), inner


def time_plan(impl: Impl, x: np.ndarray) -> tuple[float | None, int]:
    """Median cold plan time in ns and the number of builds measured."""
    if impl.reset is None:
        return None, 0
    samples: list[int] = []
    while len(samples) < PLAN_RUNS and sum(samples) < PLAN_BUDGET_NS:
        impl.reset()
        t0 = time.perf_counter_ns()
        impl.make(x)
        samples.append(time.perf_counter_ns() - t0)
    return median(samples), len(samples)


def flops(n: int, kind: str) -> float:
    return (5.0 if kind == "complex" else 2.5) * n * math.log2(n)


def cpu_name() -> str:
    try:
        if sys.platform == "win32":
            import winreg

            key = winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0"
            )
            return winreg.QueryValueEx(key, "ProcessorNameString")[0].strip()
        if sys.platform == "darwin":
            return subprocess.check_output(
                ["sysctl", "-n", "machdep.cpu.brand_string"], text=True
            ).strip()
        for line in Path("/proc/cpuinfo").read_text().splitlines():
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return platform.processor() or "unknown"


def numpy_backend() -> dict:
    """BLAS/LAPACK names and versions plus SIMD support, without build paths."""
    try:
        cfg = np.show_config(mode="dicts")
    except TypeError:  # numpy < 1.26
        return {}
    deps = cfg.get("Build Dependencies", {})
    keep = ("name", "version", "openblas configuration")
    return {
        "blas": {k: v for k, v in deps.get("blas", {}).items() if k in keep},
        "lapack": {k: v for k, v in deps.get("lapack", {}).items() if k in keep},
        "simd": cfg.get("SIMD Extensions", {}),
    }


def machine_info() -> dict:
    return {
        "cpu": cpu_name(),
        "logical_cpus": os.cpu_count(),
        "os": f"{platform.system()} {platform.release()}",  # no build number
        "arch": platform.machine(),
        "python": f"{platform.python_implementation()} {platform.python_version()}",
        "numpy": np.__version__,
        "numpy_backend": numpy_backend(),
        "scipy": scipy.__version__ if scipy else None,
        "pyfftw": pyfftw.__version__ if pyfftw else None,
        "fftw_threads": 1,
        "fftw_planner": "FFTW_MEASURE",
    }


def run_benchmarks(sizes: dict[str, list[int]], runs: int) -> list[dict]:
    rng = np.random.default_rng(0)
    impls = build_impls()
    results = []
    for family, ns in sizes.items():
        for n in ns:
            xc = rng.standard_normal(n) + 1j * rng.standard_normal(n)
            xr = rng.standard_normal(n)
            refs = {"complex": np.fft.fft(xc), "real": np.fft.rfft(xr)}
            for impl in impls:
                if not impl.applies(n):
                    continue
                x = xc if impl.kind == "complex" else xr
                plan_ns, plan_runs = time_plan(impl, x)
                run = impl.make(x)
                err = rel_err(np.asarray(run()), refs[impl.kind])
                if err > 1e-9:
                    raise RuntimeError(f"{impl.name} N={n}: relative error {err:.2e}")
                med, best, inner = time_exec(run, runs)
                row = {
                    "impl": impl.name,
                    "kind": impl.kind,
                    "family": family,
                    "n": n,
                    "route": impl.route(n) if impl.route else None,
                    "plan_ns": plan_ns,
                    "plan_runs": plan_runs,
                    "exec_ns_median": med,
                    "exec_ns_min": best,
                    "runs": runs,
                    "inner": inner,
                    "rel_err_vs_numpy": err,
                    "mflops": flops(n, impl.kind) / med * 1e3,
                }
                results.append(row)
                print(f"{family:>9} N={n:<8} {impl.name:<16} {med / 1e3:>12.2f} us", flush=True)
    add_slowdown(results)
    return results


def add_slowdown(results: list[dict]) -> None:
    ref_name = (
        {"complex": "fftw", "real": "fftw-rfft"}
        if pyfftw
        else {"complex": "numpy", "real": "numpy-rfft"}
    )
    ref = {
        (r["kind"], r["n"]): r["exec_ns_median"]
        for r in results
        if r["impl"] == ref_name[r["kind"]]
    }
    for r in results:
        r["slowdown_vs"] = ref_name[r["kind"]]
        r["slowdown"] = r["exec_ns_median"] / ref[(r["kind"], r["n"])]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--quick", action="store_true", help="a few sizes only, for smoke tests")
    ap.add_argument("--runs", type=int, default=30, help="timed samples per measurement")
    ap.add_argument("--out", type=Path, help="output JSON (default: benchmarks/results/)")
    args = ap.parse_args()
    if args.runs < 30 and not args.quick:
        ap.error("--runs must be >= 30 for a full run")

    started = datetime.now(UTC)
    results = run_benchmarks(QUICK_SIZES if args.quick else SIZES, args.runs)
    stamp = started.strftime("%Y%m%d-%H%M%S")
    out = args.out or RESULTS_DIR / f"{'quick' if args.quick else 'bench'}-{stamp}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "schema": 1,
        "created_utc": started.isoformat(timespec="seconds"),
        "duration_s": round((datetime.now(UTC) - started).total_seconds(), 1),
        "quick": args.quick,
        "machine": machine_info(),
        "methodology": {
            "timer": "time.perf_counter_ns",
            "warmup_calls": WARMUP,
            "runs": args.runs,
            "statistic": "median of runs (each run = inner calls, divided by inner)",
            "min_sample_ns": MIN_SAMPLE_NS,
            "plan_runs_max": PLAN_RUNS,
            "plan_budget_ns": PLAN_BUDGET_NS,
            "mflops_complex": "5 N log2 N / t",
            "mflops_real": "2.5 N log2 N / t",
            "python_loops_max_n": LOOP_MAX_N,
        },
        "results": results,
    }
    out.write_text(json.dumps(payload, indent=1))
    print(f"\nwrote {out}")


if __name__ == "__main__":
    main()
