#!/usr/bin/env python3
"""Independent offline replay of DCIM Lab's dcim-slot-1 cycle accounting."""
from fractions import Fraction
from pathlib import Path
from itertools import product
from math import isclose
import hashlib
import json
import sys


def verify(ok, reason):
    if not ok:
        raise ValueError(reason)


def up(a, b):
    return (a + b - 1) // b if b else 0


def shape(s):
    m, k, n, groups = (s[key] for key in ("m", "k", "n", "groups"))
    if s["kind"] in ("Depthwise", "Conv2D"):
        spatial = lambda x: (x + 2*s["pad"] - s["kernel"]) // s["stride"] + 1
        m = spatial(s["h"]) * spatial(s["w"])
        k = s["kernel"]**2
        if s["kind"] == "Depthwise":
            n = 1
            groups *= s["cin"]
        else:
            k *= s["cin"]
            n = s["cout"]
    acc = s["acc"] or max(32, up(2*s["bits"] + k.bit_length() - 1, 8) * 8)
    return m, k, n, groups, acc


def counted_ticks(s, p):
    m, k, n, groups, acc = shape(s)
    rk, rn = p["rows"], p["cols"]
    kt, nt = up(k, rk), up(n, rn)
    os = p["flow"] == "OS"
    window = min(m, p["osWindow"]) if os else m
    mt = up(m, window)
    payload = up(rk * rn * s["bits"], 8)
    check_bytes = up(payload, 8) if p["protection"] == "secded" else 0
    load = up(payload + check_bytes, p["write"])
    checked = p["protection"] != "none"
    shared = p["psPort"] == "shared" and not os
    zeros = m * s["zero"] // 100

    def interval(ni, mi, ki):
        width = min(rn, n - ni*rn)
        height = min(rk, k - ki*rk)
        length = min(window, m - mi*window)
        packed = p["skip"] == "compact"
        active = length - min(length, max(0, zeros-mi*window)) if packed else length
        read_bytes = length * up(width * acc, 8)
        get_x = up(up(height*s["bits"], 8), p["input"]) if active else 0
        load_psum = up(read_bytes, p["ps"]) if ki and not os else 0
        emit_psum = up(read_bytes, p["ps"]) if ki+1 < kt and not os else 0
        emit_y = up(read_bytes, p["output"]) if ki+1 == kt else 0
        start = max(load_psum, get_x + (up(length, 16) if packed else 0))
        end = start
        if active:
            end += (active-1) * max(get_x, p["ii"])
            end += max(p["ii"], p["latency"]) + p["stages"] + int(checked)
        fetch_end = (start if p["dual"] else end + (emit_psum if shared else 0)) + load
        if shared and emit_psum and p["dual"]:
            end = max(fetch_end, end)
        end += emit_psum + emit_y
        # Duration up to the next block and the drain time if this block was final.
        return max(end, fetch_end), end

    # Evaluate counts of equal intervals instead of instantiating large matrices.
    def runs(size, *cuts):
        cuts = sorted({0, size} | {x for x in cuts if 0 < x < size})
        return [(a, b-a) for a, b in zip(cuts, cuts[1:])]
    dims = [runs(nt, nt-1), runs(mt, zeros//window, zeros//window+1, mt-1), runs(kt, 1, kt-1)]
    total = 0
    for (i, cols), (j, windows), (l, slices) in product(*dims):
        total += cols * windows * slices * interval(i, j, l)[0]
    last, actual = interval(nt-1, mt-1, kt-1)
    return load + total*groups - last + actual + p["extra"] + (p["repair"] if checked else 0)


def integer_trace(vector):
    """Recompute every writeback with arbitrary-precision Python integers."""
    spec = vector["spec"]
    width, signed = vector["width"], vector["signed"]
    bits = spec["bits"]
    lane = min(spec["slice"], bits)
    shifts = list(range(0, bits, lane))
    if spec["order"] == "msb":
        shifts.reverse()
    bound = 1 << (width - int(signed))
    low, high = (-bound if signed else 0), bound - 1
    value, expected = 0, []
    for off in shifts:
        take = min(lane, bits - off)
        sign = spec["signedA"] and off + take == bits
        digits = [(x >> off) % (1 << take) for x in vector["x"]]
        if sign:
            digits = [d - (1 << take) if d >> (take - 1) else d for d in digits]
        subtotal = sum(a * b for a, b in zip(digits, vector["w"]))
        raw = (value << take) + subtotal if spec["order"] == "msb" else value + (subtotal << off)
        if spec["overflow"] == "saturate":
            value = min(high, max(low, raw))
        else:
            value = (raw - low) % (1 << width) + low
        expected.append(value)
    out = Fraction(value, 1 << spec["shift"])
    rounded = round(out) if spec["round"] == "even" else int(out) if spec["round"] == "zero" else out // 1
    return expected, rounded


def check(folder):
    root = Path(folder).resolve()

    def get(name):
        return json.loads((root/name).read_text(encoding="utf-8"))

    checks = get("sha256.json")
    verify({"experiment.json","model.json"}.issubset(checks), "Missing manifest entries")
    for name, expected in checks.items():
        file = (root/name).resolve()
        verify(root in file.parents, "External path in manifest")
        verify(hashlib.sha256(file.read_bytes()).hexdigest() == expected, "Changed file: "+name)
    model, package = get("model.json"), get("experiment.json")
    verify(model["model"] == "dcim-slot-1", "Unsupported cycle model")
    cfg = package["draft"]["config"]
    times, clocks = {}, {}
    for side in "ab":
        plan = cfg[side]
        ticks = counted_ticks(cfg["shape"], plan)
        verify(ticks == model[side]["cycles"], "Cycle mismatch on "+side)
        verify(ticks == sum(model[side]["time"].values()), "Phase mismatch on "+side)
        clock = Fraction(str(plan["freq"]))
        clocks[side] = clock
        times[side] = ticks * 1000 / clock
        verify(isclose(float(times[side]), model[side]["ns"], rel_tol=1e-12), "Time mismatch on "+side)
        print(f"{side.upper()}  {ticks:,} cycles    {float(clock):g} MHz    {float(times[side]):.9f} ns")
    win = "a" if times["a"] < times["b"] else "b" if times["a"] > times["b"] else None
    verify(win == model["delta"]["winner"], "Winner mismatch")
    if model["issues"]:
        print("Constraints not met:", *model["issues"])
    elif win:
        margin = abs(times["a"] - times["b"]) * clocks[win]/1000
        loss = int(margin) + 1
        verify(loss == model["delta"]["loss"], "Threshold mismatch")
        print(f"{win.upper()} leads. It loses with {loss} additional net cycles.")
    else:
        print("Timing tie.")
    if "probe-int.json" in checks:
        integer = get("probe-int.json")
        verify(sum(x*w for x,w in zip(integer["x"], integer["w"])) == integer["exact"], "Integer dot mismatch")
        writes, out = integer_trace(integer)
        verify(writes == [p["after"] for p in integer["planes"]], "Integer writeback mismatch")
        verify(out == integer["out"], "Rounded output mismatch")
        if "rtl/expected_acc.memh" in checks:
            mem = lambda name: [int(s, 16) for s in (root/"rtl"/name).read_text(encoding="ascii").split()]
            for name, key in (("input_x.memh", "x"), ("weight_w.memh", "w")):
                verify(mem(name) == [v % (1 << integer["spec"]["bits"]) for v in integer[key]], "Stimulus mismatch: "+name)
            verify(mem("expected_acc.memh") == [v % (1 << integer["width"]) for v in writes], "MEMH writeback mismatch")
            print(f"Integer model  {len(writes)} writebacks verified    output {out}")
        if "rtl/comparison.json" in checks:
            rows = get("rtl/comparison.json")["rows"]
            verify(len(rows) == len(writes), "Trace length mismatch")
            for predicted, row in zip(writes, rows):
                verify(row["expected"] == predicted, "Comparator mismatch")
                if row["actual"]:
                    diff = (predicted ^ int(row["actual"])) % (1 << integer["width"])
                    verify(row["bits"] == [i for i in range(integer["width"]) if diff >> i & 1], "Differing bits mismatch")
            print("RTL comparison (not a simulation):", get("rtl/comparison.json")["verdict"])
    print(f"PASS  {len(checks)} file hashes and model timing checked")
    return model


if __name__ == "__main__":
    try:
        check(Path(__file__).parent)
    except (ValueError, OSError, KeyError, TypeError, ZeroDivisionError) as exc:
        print("FAILED:", exc, file=sys.stderr)
        sys.exit(1)
