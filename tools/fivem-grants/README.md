# FiveM Grants helyi export

Indítsd az `Inditas.cmd` fájlt. Node.js 22 vagy újabb szükséges.
Add meg a saját szervered címét és az érvényes FiveM kapcsolati tokenedet.
A token bekérése rejtett; ne küldd el chatben. Az eszköz nem keres és nem szerez kapcsolati tokent.

A kliens a szerver `/client` végpontjának küld `getConfiguration` kérést,
és a válasz `grants_token` szövegét menti az `exports/<időbélyeg>/Grants.txt` fájlba.
A teljes konfigurációt és a kapcsolati tokent nem menti, külső szolgáltatáshoz nem továbbít adatot.
A Grants.txt érzékeny adat: ne oszd meg és ne tedd nyilvános tárhelyre.
HTTP címnél a forgalom titkosítatlan; ahol elérhető, HTTPS címet használj.

Parancssorból: `node grants.cjs IP:PORT célfájl`
Automatizáláshoz a kapcsolati token a `FIVEM_CLIENT_TOKEN` környezeti változóban adható át.
Meglévő fájlt nem ír felül, átirányítást nem követ, a hálózati időkorlát 15 másodperc.

A protokoll az FXEZ EXE statikus vizsgálatából következik; valódi FiveM szerverrel még nem lett igazolva.
A szerververzió, a munkamenet vagy a jogosultság miatt a mező hiányozhat.
Az eszköz nem fejt vissza escrow-fájlokat.

Helyi ellenőrzés: `node --test grants.test.cjs`
