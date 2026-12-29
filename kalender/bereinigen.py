"""FC-Bayern-Spielplan für Google Kalender: calovo-Datei ohne doppelte Spiele, mit Ort, Sender und Ergebnis.
Aufruf: bereinigen.py <calovo.ics> <openligadb.json> <ziel.ics> <ziel.json>  (die json ist für die Matchday-Karte spiel.html)"""
import json, re, sys
from urllib.parse import quote
from datetime import datetime, timedelta
from pathlib import Path

HIER = Path(__file__).parent
COMMONS = 'https://commons.wikimedia.org/wiki/'  # freie Bilder, Fotograf und Lizenz stehen auf der verlinkten Seite
KARTE = 'https://timbabob11.github.io/bobs-zentrale/kalender/spiel.html?s='
FCB = 'FC Bayern München'
TAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
RUNDE = {'1. Runde': '1. Runde', '2. Runde': '2. Runde', '3. Runde': 'Achtelfinale', '4. Runde': 'Viertelfinale', '5. Runde': 'Halbfinale', '6. Runde': 'Finale'}
WETTBEWERB = {'UEFA CHAMPIONS LEAGUE': 'Champions League', 'Franz-Beckenbauer-Supercup': 'Supercup', 'Test': 'Testspiel'}
# Teil des Vereinsnamens -> kurzer Name
KURZ = {FCB: 'FC Bayern', 'Dortmund': 'Dortmund', 'Leverkusen': 'Leverkusen', 'Mönchengladbach': 'Gladbach', 'Frankfurt': 'Frankfurt',
        'Freiburg': 'Freiburg', 'Hoffenheim': 'Hoffenheim', 'Bremen': 'Bremen', 'Mainz': 'Mainz', 'Köln': 'Köln', 'Union Berlin': 'Union Berlin',
        'Augsburg': 'Augsburg', 'Stuttgart': 'Stuttgart', 'Leipzig': 'RB Leipzig', 'Wolfsburg': 'Wolfsburg', 'Hamburger': 'HSV', 'Schalke': 'Schalke 04',
        'Paderborn': 'Paderborn', 'Elversberg': 'Elversberg', 'Heidenheim': 'Heidenheim', 'Magdeburg': 'Magdeburg', 'Osnabrück': 'Osnabrück',
        'Hertha': 'Hertha BSC', 'Bodö': 'Bodö/Glimt', 'Viking': 'Viking Stavanger', 'Arsenal': 'Arsenal', 'Atletico de Madrid': 'Atlético Madrid',
        'Lille': 'Lille', 'Slavia': 'Slavia Prag', 'Manchester United': 'Man United', 'Betis': 'Betis Sevilla', 'Real Madrid': 'Real Madrid',
        'St. Pauli': 'St. Pauli', 'Paris Saint': 'Paris SG', 'Eindhoven': 'Eindhoven', 'Atalanta': 'Atalanta Bergamo', 'Saint-Gilloise': 'Union SG'}
# Farbpunkt je Verein (kurzer Name). Rot gehört nur dem FC Bayern, andere rote Vereine bekommen ihre zweite Farbe
FARBE = {'🔴': ['FC Bayern'], '🟡': ['Dortmund', 'Union Berlin', 'Bodö/Glimt', 'Union SG'],
         '🟢': ['Bremen', 'Wolfsburg', 'Gladbach', 'Augsburg', 'Betis Sevilla'],
         '🔵': ['Schalke 04', 'HSV', 'Hoffenheim', 'Paderborn', 'Heidenheim', 'Magdeburg', 'Hertha BSC', 'Viking Stavanger', 'Lille', 'Paris SG', 'Atalanta Bergamo'],
         '⚫': ['Leverkusen', 'Frankfurt', 'Freiburg', 'Elversberg', 'Man United'], '🟣': ['Osnabrück'], '🟤': ['St. Pauli'],
         '⚪': ['Atlético Madrid', 'Köln', 'Mainz', 'Stuttgart', 'RB Leipzig', 'Real Madrid', 'Arsenal', 'Eindhoven', 'Slavia Prag']}
# Spiele, die zusätzlich frei zu sehen sind (Tag -> Sender), von Hand gepflegt
FREI = {'20270203': 'RTL'}


def feld(ev, name):
    m = re.search(rf'^{name}[^:\n]*:(.*)$', ev, re.M)
    return re.sub(r'\\([,;\\])', r'\1', m[1].strip()) if m else ''


def kurz(name):
    return next((k for teil, k in KURZ.items() if teil in name), name)


def punkt(name):
    return next((p for p, namen in FARBE.items() if name in namen), '⚪')


def lesen(text):
    """Einträge der calovo-Datei, je Spiel nur der zuletzt gepflegte."""
    text = re.sub(r'\n[ \t]', '', text.replace('\r\n', '\n'))
    events = text.split('BEGIN:VEVENT\n')[1:]
    if not text.startswith('BEGIN:VCALENDAR') or len(events) < 10 or 'END:VCALENDAR' not in text:
        raise SystemExit(f'Quelle unvollständig ({len(events)} Spiele), alte Datei bleibt.')
    spiele = []
    for ev in events:
        roh = feld(ev, 'DTSTART')
        titel, _, rest = feld(ev, 'SUMMARY').lstrip('* ').partition(' | ')
        heim, _, gast = titel.partition(' - ')
        s = dict(uid=feld(ev, 'UID'), titel=titel, rest=rest, heim=heim, gast=gast, ort=feld(ev, 'LOCATION'), geaendert=feld(ev, 'LAST-MODIFIED'),
                 offen=len(roh) == 8, start=datetime.strptime(roh[:15], '%Y%m%d' if len(roh) == 8 else '%Y%m%dT%H%M%S'))
        ende = feld(ev, 'DTEND')
        s['ende'] = datetime.strptime(ende[:15], '%Y%m%d' if len(ende) == 8 else '%Y%m%dT%H%M%S')
        if rest == 'Test' and s['start'].hour == 0:
            continue  # Platzhalter ohne Uhrzeit
        alt = next((a for a in spiele if 'Spieltag' in rest and (a['titel'], a['rest']) == (titel, rest)
                    and abs((a['start'] - s['start']).days) < 200), None)
        if alt is None:
            spiele.append(s)
        elif s['geaendert'] > alt['geaendert']:
            alt.update(s)
    return spiele


def partie(s, liga):
    """Das passende Spiel aus OpenLigaDB. Nicht angesetzte Spiele stehen dort mit vorläufigem Datum im Spieltag-Zeitraum."""
    for m in liga:
        a, b = m['team1']['teamName'], m['team2']['teamName']
        if FCB not in (a, b) or (a == FCB) != (s['heim'] == FCB):
            continue
        t = datetime.fromisoformat(m['matchDateTime'][:19])
        if s['start'] <= t < s['ende'] if s['offen'] else abs((t - s['start']).total_seconds()) < 43200:
            return m


def ergebnis(m):
    if m and m['matchIsFinished']:
        return next(([r['pointsTeam1'], r['pointsTeam2']] for r in m['matchResults'] if r['resultTypeID'] == 2), None)


def sender(s, wett):
    t, tag = s['start'], s['start'].weekday()
    if t >= datetime(2027, 7, 1) or wett in ('Testspiel', 'Supercup'):
        return 'steht noch nicht fest'
    if s['offen']:
        return 'WOW oder DAZN, je nach Anstoß' if wett == 'Bundesliga' else 'steht noch nicht fest'
    if wett == 'Bundesliga':
        tv = 'DAZN' if tag == 6 else 'WOW (Sky)'
    elif wett == 'Champions League':
        tv = 'Prime oder DAZN' if tag == 1 else 'DAZN'
    elif wett == 'DFB-Pokal':
        tv = 'WOW (Sky)'
    else:
        return 'steht noch nicht fest'
    frei = FREI.get(t.strftime('%Y%m%d'))
    return tv + (f', auch frei bei {frei}' if frei else '')


def stadion(s, stadien):
    ort = s['ort'].lower()
    return next((x for x in stadien if ort and ort in [n.lower() for n in x['namen']]), None) or \
        next((x for x in stadien if s['heim'] != FCB and x['verein'] in s['heim']), None)


def zeile(name, wert):
    """Eine ICS-Zeile, umbrochen nach höchstens 74 Byte."""
    aus, stueck = [], ''
    for z in f'{name}:{wert}':
        if len((stueck + z).encode()) > 73:
            aus.append(stueck)
            stueck = ''
        stueck += z
    return '\r\n '.join(aus + [stueck]) + '\r\n'


def esc(t):
    return t.replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\n', '\\n')


def aufbereiten(s, liga, stadien):
    """Alles, was Termin und Matchday-Karte zeigen."""
    wett, _, runde = s['rest'].partition(' | ')
    wett = WETTBEWERB.get(wett, wett)
    st, m, t = stadion(s, stadien) or {}, partie(s, liga), s['start']
    if s['offen']:
        letzter = s['ende'] - timedelta(days=1)
        wann = f'{TAGE[t.weekday()]} {t:%d.%m.} bis {TAGE[letzter.weekday()]} {letzter:%d.%m.%Y}, genaue Uhrzeit folgt'
    else:
        wann = f'{TAGE[t.weekday()]} {t:%d.%m.%Y}, {t:%H:%M} Uhr'
    runde = RUNDE.get(runde, runde)
    return dict(id=s['uid'].split('@')[0], heim=kurz(s['heim']), gast=kurz(s['gast']), wett=wett, runde=runde,
                art='neutraler Platz' if (wett, runde) == ('DFB-Pokal', 'Finale') else 'Heimspiel' if s['heim'] == FCB else 'Auswärtsspiel',
                ort=s['ort'] or st.get('namen', [''])[0], adresse=st.get('stadt', ''), bild=st.get('bild', ''), wann=wann,
                zeit='' if s['offen'] else f'{t:%H:%M}', tv=sender(s, wett), tore=ergebnis(m), liga=m and m['matchID'],
                wappen=[m[k]['teamIconUrl'].replace('http:', 'https:') for k in ('team1', 'team2')] if m else ['', ''])


def eintrag(s, d):
    tore = d['tore']
    # Jeder Verein mit seinem Farbpunkt, der Heimverein zuerst
    paarung = ' – '.join(f'{punkt(n)} {n}' for n in (d['heim'], d['gast']))
    titel = paarung + (f' {tore[0]}:{tore[1]}' if tore else '') + f" | {d['wett']}" + (' (Termin offen)' if s['offen'] else '')
    ort = ', '.join(x for x in (d['ort'], d['adresse']) if x)
    text = [f'<a href="{KARTE}{d["id"]}"><b>🖼️ Matchday-Karte öffnen</b></a>'] + ([f'🏁 <b>Endstand {tore[0]}:{tore[1]}</b>'] if tore else []) + [
        f"🏆 {d['wett']}{' · ' + d['runde'] if d['runde'] else ''}", f"🏟️ {ort} ({d['art']})", f"🕒 {d['wann']}"] + ([] if tore else [f"📺 {d['tv']}"])
    if d['bild']:
        text.append(f'📷 <a href="{COMMONS}File:{quote(d["bild"])}">Stadionbild ansehen</a>')
    art = ';VALUE=DATE' if s['offen'] else ';TZID=Europe/Berlin'
    form = '%Y%m%d' if s['offen'] else '%Y%m%dT%H%M%S'
    return ('BEGIN:VEVENT\r\n' + zeile('UID', s['uid']) + zeile('DTSTART' + art, s['start'].strftime(form)) + zeile('DTEND' + art, s['ende'].strftime(form))
            + zeile('SUMMARY', esc(titel)) + zeile('LOCATION', esc(ort)) + zeile('DESCRIPTION', esc('\n'.join(text)))
            + zeile('DTSTAMP', s['geaendert']) + zeile('LAST-MODIFIED', s['geaendert']) + f'SEQUENCE:{4 if tore else 3}\r\n'
            + 'STATUS:CONFIRMED\r\nTRANSP:TRANSPARENT\r\nEND:VEVENT\r\n')


KOPF = '''BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Timbabob11//Bayern-Kalender//DE
METHOD:PUBLISH
CALSCALE:GREGORIAN
X-WR-CALNAME:FC Bayern München
X-WR-CALDESC:Spiele mit Ort\\, Sender\\, Ergebnis (calovo\\, OpenLigaDB)
X-WR-TIMEZONE:Europe/Berlin
X-APPLE-CALENDAR-COLOR:#DC052D
REFRESH-INTERVAL;VALUE=DURATION:PT6H
X-PUBLISHED-TTL:PT6H
BEGIN:VTIMEZONE
TZID:Europe/Berlin
BEGIN:DAYLIGHT
TZNAME:CEST
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:19810329T030000
RRULE:FREQ=YEARLY;INTERVAL=1;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZNAME:CET
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
DTSTART:19961027T030000
RRULE:FREQ=YEARLY;INTERVAL=1;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE
'''.replace('\n', '\r\n')


if __name__ == '__main__':
    quelle, liga, ziel, daten = map(Path, sys.argv[1:])
    liga, stadien = json.loads(liga.read_text('utf-8')), json.loads((HIER / 'stadien.json').read_text('utf-8'))
    spiele = [(s, aufbereiten(s, liga, stadien)) for s in lesen(quelle.read_bytes().decode('utf-8'))]
    ziel.write_bytes((KOPF + ''.join(eintrag(s, d) for s, d in spiele) + 'END:VCALENDAR\r\n').encode('utf-8'))
    daten.write_text('{\n' + ',\n'.join(f'"{d["id"]}": {json.dumps(d, ensure_ascii=False)}' for _, d in spiele) + '\n}\n', 'utf-8')
    print(len(spiele), 'Spiele geschrieben')
