"""Plot benchmark results and export them for the website.

Run from python/:  python -m benchmarks.plot_results [results.json]

With no argument, uses the newest benchmarks/results/bench-*.json. Writes
docs/img/bench_time.png, docs/img/bench_mflops.png and
web/public/bench-results.json.
"""

import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RESULTS_DIR = Path(__file__).parent / "results"
IMG_DIR = ROOT / "docs" / "img"
WEB_JSON = ROOT / "web" / "public" / "bench-results.json"

# impl name -> (label, color, linestyle); order is legend order.
STYLE = {
    "complex": {
        "python-loops": ("pure-Python loops", "#9e9e9e", ":"),
        "fftlab": ("fftlab (auto)", "#d62728", "-"),
        "fftlab-stockham": ("fftlab Stockham", "#ff9896", "--"),  # runs before the routing change
        "fftlab-radix2": ("fftlab radix-2", "#ff9896", "--"),
        "numpy": ("numpy.fft", "#1f77b4", "-"),
        "scipy": ("scipy.fft", "#2ca02c", "-"),
        "fftw": ("FFTW (pyfftw)", "#000000", "-"),
    },
    "real": {
        "fftlab-rfft": ("fftlab rfft", "#d62728", "-"),
        "numpy-rfft": ("numpy.fft.rfft", "#1f77b4", "-"),
        "scipy-rfft": ("scipy.fft.rfft", "#2ca02c", "-"),
        "fftw-rfft": ("FFTW rfft", "#000000", "-"),
    },
}
WEB_FIELDS = (
    "impl",
    "kind",
    "family",
    "n",
    "route",
    "plan_ns",
    "exec_ns_median",
    "exec_ns_min",
    "mflops",
    "slowdown",
    "slowdown_vs",
)


def latest_results() -> Path:
    files = sorted(RESULTS_DIR.glob("bench-*.json"))
    if not files:
        raise SystemExit("no benchmarks/results/bench-*.json; run python -m benchmarks.bench")
    return files[-1]


def plot(results: list[dict], metric: str, ylabel: str, path: Path, title: str) -> None:
    fig, axes = plt.subplots(1, 2, figsize=(13, 5), sharey=metric == "mflops")
    for ax, kind in zip(axes, ("complex", "real"), strict=True):
        for impl, (label, color, ls) in STYLE[kind].items():
            rows = sorted((r for r in results if r["impl"] == impl), key=lambda r: r["n"])
            if not rows:
                continue
            value = (
                (lambda r: r["exec_ns_median"] / 1e3)
                if metric == "time"
                else (lambda r: r["mflops"])
            )
            pow2 = [r for r in rows if r["family"] == "pow2"]
            other = [r for r in rows if r["family"] != "pow2"]
            ax.plot(
                [r["n"] for r in pow2],
                [value(r) for r in pow2],
                ls,
                color=color,
                marker="o",
                ms=3,
                label=label,
            )
            ax.plot(
                [r["n"] for r in other],
                [value(r) for r in other],
                "x",
                color=color,
                ms=5,
                alpha=0.8,
            )
        ax.set_xscale("log", base=2)
        ax.set_yscale("log")
        ax.set_xlabel("N (lines: powers of 2; x: other sizes)")
        ax.set_ylabel(ylabel)
        ax.set_title(f"{'Complex FFT' if kind == 'complex' else 'Real-input FFT'}")
        ax.grid(True, which="both", alpha=0.25)
        ax.legend(fontsize=8)
    fig.suptitle(title)
    fig.tight_layout()
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=130)
    plt.close(fig)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("results", nargs="?", type=Path, help="results JSON (default: newest)")
    args = ap.parse_args()
    src = args.results or latest_results()
    data = json.loads(src.read_text())
    results = data["results"]
    machine = data["machine"]
    subtitle = f"{machine['cpu']}, {machine['python']}, numpy {machine['numpy']}"

    plot(
        results,
        "time",
        "median time per call (µs)",
        IMG_DIR / "bench_time.png",
        f"Execution time vs N  ({subtitle})",
    )
    plot(
        results,
        "mflops",
        "MFLOPS (5 N log2 N / t; 2.5 for real)",
        IMG_DIR / "bench_mflops.png",
        f"MFLOPS vs N  ({subtitle})",
    )

    WEB_JSON.parent.mkdir(parents=True, exist_ok=True)
    web = {
        "source": src.name,
        "created_utc": data["created_utc"],
        "machine": machine,
        "methodology": data["methodology"],
        "results": [{k: r[k] for k in WEB_FIELDS} for r in results],
    }
    WEB_JSON.write_text(json.dumps(web, indent=1))
    print(
        f"read {src}\nwrote {IMG_DIR / 'bench_time.png'}\nwrote {IMG_DIR / 'bench_mflops.png'}"
        f"\nwrote {WEB_JSON}"
    )


if __name__ == "__main__":
    main()
