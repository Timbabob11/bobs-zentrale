"""FC-Bayern-Spielplan ohne doppelte Spiele: liest die Datei vom Anbieter (calovo), schreibt fc-bayern.ics.
Aufruf: bereinigen.py <quelle.ics> <ziel.ics>"""
import re, sys
from datetime import datetime
from pathlib import Path


def feld(ev, name):
    m = re.search(rf'^{name}[^:\n]*:(.*)$', re.sub(r'\n[ \t]', '', ev), re.M)
    return m[1].strip() if m else ''


def bereinigen(text):
    text = text.replace('\r\n', '\n')
    teile = re.split(r'(?=^BEGIN:VEVENT$)', text, flags=re.M)
    kopf, events = teile[0], teile[1:]
    if not kopf.startswith('BEGIN:VCALENDAR') or len(events) < 10 or 'END:VCALENDAR' not in events[-1]:
        raise SystemExit(f'Quelle unvollständig ({len(events)} Spiele), alte Datei bleibt.')
    events[-1] = events[-1].split('END:VCALENDAR')[0]
    behalten = []  # [Titel, Tag, geändert, Eintrag]
    for ev in events:
        titel = feld(ev, 'SUMMARY').lstrip('* ')
        tag = datetime.strptime(feld(ev, 'DTSTART')[:8], '%Y%m%d')
        neu = [titel, tag, feld(ev, 'LAST-MODIFIED'), ev]
        # Gleiche Paarung am gleichen Spieltag innerhalb einer Saison = doppelt, der zuletzt gepflegte Eintrag gewinnt
        alt = next((b for b in behalten if 'Spieltag' in titel and b[0] == titel and abs((b[1] - tag).days) < 200), None)
        if alt is None:
            behalten.append(neu)
        elif neu[2] > alt[2]:
            alt[:] = neu
    print(f'{len(events)} gelesen, {len(events) - len(behalten)} doppelte entfernt')
    return (kopf + ''.join(b[3] for b in behalten) + 'END:VCALENDAR\n').replace('\n', '\r\n')


if __name__ == '__main__':
    aus = bereinigen(Path(sys.argv[1]).read_bytes().decode('utf-8'))
    Path(sys.argv[2]).write_bytes(aus.encode('utf-8'))
