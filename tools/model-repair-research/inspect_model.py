"""Read-only, reference-free inspection. Does not decrypt or repair assets."""
import datetime
import json
import pathlib
import struct
import sys
import uuid
import zlib

LIMIT = 512 * 1024 * 1024
MAGIC = bytes.fromhex('01defa02')


def flags_size(flags):
    base = 0x2000 << (flags & 15)
    return sum(((flags >> shift) & mask) * base * numerator // denominator
               for shift, mask, numerator, denominator in (
                   (4,1,16,1),(5,3,8,1),(7,15,4,1),(11,63,2,1),
                   (17,127,1,1),(24,1,1,2),(25,1,1,4),(26,1,1,8),(27,1,1,16)))


def inspect(path):
    result = {'file': str(path), 'repaired': False, 'reference_used': False}
    if not path.is_file():
        raise ValueError('Nem létező fájl. Egy .ydr, .ydd vagy .yft fájlt adj meg.')
    if path.stat().st_size > LIMIT:
        raise ValueError('A fájl meghaladja az ellenőrző 512 MB-os méretkorlátját.')
    data = path.read_bytes()
    result['file_bytes'] = len(data)
    if data.startswith(b'FXAP'):
        result.update(status='FXAP', message='FXAP fejléc található. A modell belső adatait ez az ellenőrző nem tudja megvizsgálni.')
        return result
    if len(data) < 16 or data[:4] != b'RSC7':
        result.update(status='UNKNOWN_FORMAT', message='Nem felismerhető RSC7 modell. Ebből nem állapítható meg, hogy a fájl hibás-e.')
        return result
    version, sf, gf = struct.unpack_from('<3I', data, 4)
    ss, gs = flags_size(sf), flags_size(gf)
    decoder = zlib.decompressobj(-15)
    raw = decoder.decompress(data[16:], LIMIT+1)
    if len(raw) > LIMIT or decoder.unconsumed_tail:
        raise ValueError('A kibontott adat meghaladja az 512 MB-os méretkorlátot.')
    if not decoder.eof:
        raise ValueError('A tömörített adatfolyam hiányos vagy nem olvasható végig.')
    result.update(format='RSC7', version=version, raw_bytes=len(raw),
                  system_bytes=ss, graphics_bytes=gs, markers=[], buffer_candidates=[])
    warnings = []
    if len(raw) != ss+gs:
        warnings.append('A kibontott méret eltér a fejlécből számított mérettől.')
    if decoder.unused_data:
        warnings.append('A tömörített adatfolyam után további bájtok találhatók.')
    cursor = 0
    while True:
        marker = raw.find(MAGIC, cursor)
        if marker < 0:
            break
        cursor = marker+4
        result['markers'].append(hex(marker))
        base = marker-64
        if base < 0 or marker+36 > len(raw):
            continue
        stride = struct.unpack_from('<H', raw, base+8)[0]
        count = struct.unpack_from('<I', raw, base+24)[0]
        ptr = struct.unpack_from('<Q', raw, base+16)[0]
        segment, offset = ptr >> 28, ptr & 0x0fffffff
        segment_size = ss if segment == 5 else gs if segment == 6 else 0
        raw_offset = offset if segment == 5 else ss+offset
        size = count*stride
        if (not 0 < stride <= 512 or not 0 < count <= 10000000
                or offset+size > segment_size or raw_offset+size > len(raw)):
            continue
        result['buffer_candidates'].append({
            'marker_offset': hex(marker), 'vertex_count': count, 'stride': stride,
            'data_offset': hex(raw_offset), 'descriptor_bytes': 32,
        })
    result['warnings'] = warnings
    if result['buffer_candidates']:
        result.update(status='MARKED_BUFFER_CANDIDATES', message=
            'A korábbi rossz mintákban is látott jelölő megtalálható, lehetséges vertexbuffer mellett. '
            'Ez átalakított vertexadatokra utalhat. Az automatikus javításhoz szükséges képlet még nem ismert.')
    elif result['markers']:
        result.update(status='UNCONFIRMED_MARKER', message=
            'A jelölő megtalálható, de mellette nem sikerült értelmezhető vertexbuffert azonosítani. A fájl állapota bizonytalan.')
    else:
        result.update(status='NO_KNOWN_MARKER', message=
            'Az RSC7 adatfolyam kibontható, a vizsgált jelölő nem található. Ez önmagában nem bizonyítja, hogy a modell hibátlan.')
    return result


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    paths = sys.argv[1:]
    if not paths:
        paths = [input('Add meg a modell teljes útvonalát (vagy húzd a fájlt a BAT-ra): ').strip().strip('"')]
    results, lines = [], ['ISMERETLEN MODELL ELLENŐRZÉSE', 'Ez az eszköz nem módosít és nem javít modelleket.', '']
    for value in paths:
        path = pathlib.Path(value).expanduser().absolute()
        try:
            result = inspect(path)
        except (OSError, ValueError, zlib.error, struct.error) as error:
            result = {'file':str(path), 'status':'INSPECTION_ERROR', 'message':str(error), 'repaired':False}
        results.append(result)
        lines.extend([f'Fájl: {path}', f'Eredmény: {result["message"]}'])
        if 'raw_bytes' in result:
            lines.append(f'Kibontott méret: {result["raw_bytes"]} bájt')
            lines.append(f'Jelölők: {len(result["markers"])}; lehetséges vertexbufferek: {len(result["buffer_candidates"])}')
            for candidate in result['buffer_candidates'][:20]:
                lines.append(f'  {candidate["marker_offset"]}: {candidate["vertex_count"]} vertex, {candidate["stride"]} bájt/vertex')
            if len(result['buffer_candidates']) > 20:
                lines.append('  A további találatok a JSON jelentésben láthatók.')
            lines.extend('Megjegyzés: '+warning for warning in result['warnings'])
        lines.append('')
    lines.append('A geometria helyességét és a játékbeli működést ez a vizsgálat nem igazolja.')
    text = '\n'.join(lines)
    print(text)
    folder = pathlib.Path(__file__).resolve().parent / 'jelentesek'
    folder.mkdir(exist_ok=True)
    stem = datetime.datetime.now().strftime('%Y%m%d_%H%M%S')+'_'+uuid.uuid4().hex[:6]
    report = folder / (stem+'.txt')
    report.write_text(text, encoding='utf-8-sig')
    report.with_suffix('.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'Jelentés: {report}')
    return int(any(r['status']=='INSPECTION_ERROR' for r in results))


if __name__ == '__main__':
    sys.exit(main())
