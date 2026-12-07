"""Read-only experiments on paired model buffers; this is NOT a model fixer."""
import argparse
import collections
import json
import pathlib
import struct

MASK = 0xffffffff
MAGIC = bytes.fromhex('01defa02')


def rol(x, r):
    r %= 32
    return ((x << r) | (x >> ((32-r) % 32))) & MASK


def fits(good, bad):
    result = []
    for r in range(32):
        variants = (
            ('rotate_then_add', [(b-rol(g, r)) & MASK for g, b in zip(good, bad)]),
            ('add_then_rotate', [(rol(b, r)-g) & MASK for g, b in zip(good, bad)]),
            ('rotate_then_xor', [b ^ rol(g, r) for g, b in zip(good, bad)]),
            ('xor_then_rotate', [rol(b, r) ^ g for g, b in zip(good, bad)]),
        )
        for name, values in variants:
            if len(set(values)) == 1:
                result.append((name, r, values[0]))
    return result


def streams(seed, length):
    for name, multiplier, increment in (
        ('lcg_numerical_recipes', 1664525, 1013904223),
        ('lcg_msvc', 214013, 2531011),
        ('lcg_glibc', 1103515245, 12345),
        ('lcg_borland', 22695477, 1),
    ):
        x = seed
        out = [x]
        for _ in range(length-1):
            x = (x*multiplier+increment) & MASK
            out.append(x)
        yield name, out
    x = seed
    out = [x]
    for _ in range(length-1):
        x ^= (x << 13) & MASK
        x ^= x >> 17
        x ^= (x << 5) & MASK
        out.append(x)
    yield 'xorshift32_13_17_5', out
    x = seed
    out = []
    for _ in range(length):
        x = (x+0x9e3779b9) & MASK
        z = ((x ^ (x >> 16))*0x21f0aaad) & MASK
        z = ((z ^ (z >> 15))*0x735a2d97) & MASK
        out.append(z ^ (z >> 15))
    yield 'splitmix32', out


def inspect_pair(good_path, bad_path):
    good, bad = good_path.read_bytes(), bad_path.read_bytes()
    records = []
    cursor = 0
    while True:
        marker = bad.find(MAGIC, cursor)
        if marker < 0:
            break
        cursor = marker+4
        base = marker-64
        if base < 0 or marker+36 > len(bad):
            continue
        stride = struct.unpack_from('<H', bad, base+8)[0]
        ptr = struct.unpack_from('<Q', bad, base+16)[0]
        count = struct.unpack_from('<I', bad, base+24)[0]
        # These samples have system-memory vertex buffers and stride 36.
        if ptr >> 28 != 5 or stride != 36 or not 3 <= count <= 100000:
            continue
        start = ptr & 0xfffffff
        if start+count*stride > min(len(good), len(bad)):
            continue
        descriptor = bad[marker+4:marker+36]
        rows = [list(descriptor[i:i+8]) for i in range(0, 32, 8)]
        relations = []
        for i in range(4):
            for j in range(i+1, 4):
                for name, values in (
                    ('xor', [x ^ y for x, y in zip(rows[i], rows[j])]),
                    ('subtract', [(x-y) & 255 for x, y in zip(rows[i], rows[j])]),
                    ('reverse_subtract', [(y-x) & 255 for x, y in zip(rows[i], rows[j])]),
                    ('add', [(x+y) & 255 for x, y in zip(rows[i], rows[j])]),
                ):
                    if max(values) <= 3:
                        relations.append({'rows': [i,j], 'operation': name, 'values': values})
        positions = []
        summary = collections.Counter()
        unmatched = []
        for vertex in range(count):
            offset = start+vertex*stride
            g = struct.unpack_from('<9I', good, offset)
            b = struct.unpack_from('<9I', bad, offset)
            for name, section in [('position',slice(0,3)), ('normal',slice(3,6)), ('uv',slice(7,9))]:
                candidates = fits(g[section], b[section])
                summary[name+'_matched' if candidates else name+'_unmatched'] += 1
                if not candidates and len(unmatched) < 10:
                    unmatched.append([vertex, name])
                if name == 'position':
                    positions.append(candidates)
        # Search a bounded, explicitly named set of PRNG hypotheses. Constants
        # are inferred from reference data only for evaluating the hypotheses.
        seeds = {int.from_bytes(descriptor[i:i+4], endian)
                 for i in range(29) for endian in ('little','big')}
        words = struct.unpack('<8I', descriptor)
        seeds.update((a ^ b) for a in words for b in words)
        seeds.update((a+b) & MASK for a in words for b in words)
        seeds.update((a-b) & MASK for a in words for b in words)
        target_sets = []
        for candidates in positions[:5]:
            values = set()
            for _, r, k in candidates:
                for value in (k, (-k)&MASK, rol(k,r), rol(k,-r)):
                    values.add(value)
            target_sets.append(values)
        hits = []
        checked = 0
        for seed in seeds:
            for name, sequence in streams(seed, 128):
                for offset in range(32):
                    for step in (1,2,3,4,5,6,7,8,9,12,16):
                        checked += 1
                        if all(sequence[offset+i*step] in allowed for i,allowed in enumerate(target_sets)):
                            hits.append({'generator':name,'seed':hex(seed),'offset':offset,'step':step})
        records.append({
            'marker_offset':hex(marker), 'stride':stride, 'vertex_count':count,
            'descriptor':descriptor.hex(), 'small_byte_relations':relations,
            'reference_fit_counts':dict(summary), 'unmatched_examples':unmatched,
            'first_position_fits':positions[:8], 'prng_hypotheses_checked':checked,
            'prng_hits':hits,
        })
    return {'file':bad_path.name,'buffers':records}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('scratchpad', type=pathlib.Path)
    parser.add_argument('--report', type=pathlib.Path, required=True)
    args = parser.parse_args()
    results = []
    for bad in sorted(args.scratchpad.glob('b_*.bin')):
        good = bad.with_name('g_'+bad.name[2:])
        if good.exists():
            result = inspect_pair(good,bad)
            results.append(result)
            print(bad.name, 'buffers:',len(result['buffers']), flush=True)
    report = {
        'purpose':'Hypothesis testing, not a generic fixer',
        'limitations':'No descriptor-to-transform formula proven. No files repaired. PRNG search only covers the named bounded hypotheses.',
        'results':results,
    }
    args.report.write_text(json.dumps(report,indent=2),encoding='utf-8')
    print('Report:', args.report)


if __name__ == '__main__':
    main()
