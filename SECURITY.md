# Launcher biztonsági javítások és élesítés

Ez a dokumentum a launcher és a kapcsolódó resource biztonsági javításait írja le. Nem tartalmaz natív anticheat-szolgáltatást vagy kernel-drivert. A `fayhwid.exe` továbbra is egyszer lefutó azonosítógyűjtő; a HWID nem kliens-hitelességi bizonyíték.

## Jelenlegi élesítési korlát

A korábbi, terjesztett kliensbe épített HMAC-titok eltávolítva. A szerveroldali v2 megvalósítás a `D:\fay\resources\fay_launcher` resource-ban készült el, a `fay_connection` csatlakozási folyamatával együtt. A régi HMAC-titok a resource konfigurációjából is kikerült. A tényleges HTTPS-kiszolgálás és éles FiveM-integráció még nincs tesztelve vagy aktiválva. Telepítési útmutató: `D:\fay\resources\fay_launcher\deploy\README.md`.

A `src/security/auth.json` `apiBaseUrl` értéke Windows VPS-re és az `auth.fayrpg.com` aldomainre van előkészítve: `https://auth.fayrpg.com/fay_launcher`. A DNS-t és az éles proxyt még be kell állítani. A launcher hibás hitelesítésnél nem indít FiveM-et; a publikáló szkript csak működő, `authReady: true` állapotú HTTPS v2 backend mellett enged tovább. Ellenőrzés: `npm run check:auth`. Nincs HTTP/HMAC kompatibilitási visszaesés. A Windows-csomag útmutatója a resource `deploy/WINDOWS.md` fájlja.

## Szerveroldali v2 szerződés

`POST <apiBaseUrl>/handshake`, JSON törzs:

```json
{
  "protocol": 2,
  "v": "2.0.0",
  "mid": "32_HEXADECIMALIS_KARAKTER",
  "hwid": {
    "algorithm": 1,
    "identityScheme": "native-v1",
    "source": "native",
    "strong": true,
    "componentSchema": 2,
    "components": { "board": "64_kisbetus_hex_karakter" }
  }
}
```

Sikeres válasz:

```json
{
  "ok": true,
  "phase": "pending",
  "session": {
    "token": "legalabb_32_veletlen_urlbiztos_karakter",
    "expiresAt": 1790000000000
  }
}
```

A fenti időbélyeg csak formátumpélda. A valódi érték UTC Unix idő ezredmásodpercben: a kliens órájához képest jövőbeli, legfeljebb 15 perces lejárat. A token 32–4096 karakter, engedélyezett karakterei: `A-Z a-z 0-9 . _ ~ -`. Javasolt 32 kriptográfiailag véletlen bájt base64url formában. A szerver a token hash-ét tárolja és önállóan ellenőrzi a lejáratot. Szinkronizált kliensóra szükséges.

`POST <apiBaseUrl>/heartbeat`: azonos törzs, `Authorization: Bearer <token>` fejléccel. Siker: `{ "ok": true }`, vagy az előző formátum szerinti új `session`, amely megújítja és szükség esetén cseréli a tokent. Új session nélkül az eredeti lejárat változatlan; a szervernek ezért időben meg kell újítania a munkamenetet. A kliens csak memóriában tartja a tokent, a renderer nem kapja meg.

Elutasítás például `{ "ok": false, "code": "BANNED", "message": "..." }`. További kódok: `OUTDATED`, `REVOKED`, `SESSION_EXPIRED`. A kifejezett elutasítás leállítja az életjeleket; hálózati hiba legfeljebb 120 másodperces türelmi időt kap az utolsó elfogadott életjeltől. A launcher nem zárja be erővel a játékot. Az engedélyezést, a lejáratot és a játékos leválasztását a szervernek is érvényesítenie kell.

**A handshake önmagában nem játékos-bejelentkezés és nem anticheat-attesztáció.** A kézfogás csak 2 perces függő munkamenetet ad. A FiveM csatlakozási képernyőjén a szerver egy egyszer használatos kódot jelenít meg; ezt a launcher `POST <apiBaseUrl>/pair` végpontján, bearer fejléccel és `{ "code": "..." }` törzzsel küldi vissza. A szerver ekkor a FiveM által megadott license-hez és kapcsolati azonosítóhoz köt, és új tokent ad `phase: "paired"` értékkel. A korábbi token érvénytelen lesz. A kód nem kerül indítási URL-be, argumentumba vagy naplóba. A kliens által állított HWID továbbra sem igazolja a kliensprogram sértetlenségét. A párosítás nem old fel tiltást.

## Aláírt frissítések

- RSA-3072 / SHA-256 / PKCS#1 v1.5 aláírás a `manifest.txt` pontos bájtjain; bináris aláírás a `manifest.sig` fájlban. A privát kulcs nem azonos az Authenticode-kulccsal.
- A publikus kulcs: `src/security/update-public.pem` és a generált `native/bootstrap/update-key.h`. A privát kulcs alapértelmezett helye `%USERPROFILE%\.codex\keys\fay-launcher\manifest-private.pem`; a mappa Windows-jogosultságai csak a létrehozó fióknak adnak hozzáférést. Biztonságos külső mentés szükséges. A publikus fájlok verziókezelhetők, a privát kulcs nem.
- Új gépen az aláírókulcs helyét a `FAY_MANIFEST_PRIVATE_KEY` adhatja meg. Az `npm run keys:init` egyszeri kulcslétrehozás; meglévő kulcsot nem ír felül. Kulcsforgatás külön átállási tervet igényel.
- `package.json`: `release.channel` (`stable`, `beta`, `dev`) és pozitív `release.sequence`. Minden megváltozott kiadásnál növeld a sorszámot. A verzió három számból áll (`1.2.3`); csatornánként ugyanaz a verzió is kiadható nagyobb sorszámmal. Korábbi verzióra váltás nincs engedélyezve.
- Kiadási URL: `https://fayrpg.com/launcher/<channel>/`. HTTP, átirányítás és környezeti URL-felülírás nincs engedélyezve a bootstrapperben. A csatornákhoz a bootstrappert külön kell lefordítani.
- A publikus kulcs és csatorna/sorszám a bootstrapperbe kerül. A publikáló mindig újrafordítja a bootstrappert. A buildhez MSVC és Windows SDK szükséges.
- Stable és beta kiadásnál kötelező az Authenticode-aláírás és annak utóellenőrzése. Kizárólag dev csatornán használható a `--no-sign`; a manifest kriptográfiai aláírása ott is kötelező.

## Telepítés és helyreállítás

A telepítési gyökér `%LOCALAPPDATA%\fayRPG-<channel>`. Nem használja és nem módosítja a korábbi, közösen írható ProgramData-telepítést. A régi launcher nem kapja meg automatikusan ezt az átállást: az új, megbízható forrásból származó bootstrappert külön kell terjeszteni. A régi telepítést és parancsikonokat csak ellenőrzött átállás után távolítsd el.

A kiadások a `releases/<manifest-sha256>` könyvtárba kerülnek. Az új tartalom külön staging könyvtárban készül el; minden fájl tényleges SHA-256 ellenőrzést kap, a manifestben nem szereplő fájlok nem öröklődnek át. A teljes ellenőrzés után az egyetlen `current.txt` mutató átnevezése aktiválja a kiadást. A bootstrapper saját cseréje külön, visszaállítható fájlcsere; sikertelenségekor az alkalmazásmutató nem vált át. A futó bootstrapper a következő indításig a régi kódot futtatja, a jelenlegi protokollban a kulcs/csatorna formátuma változatlan.

Hálózati kieséskor csak a korábban aktivált, aláírt manifesttel és teljes fájlellenőrzéssel igazolt kiadás indul. Hibás aláírás, visszaminősítés vagy sérült aktív metaadat esetén nincs csendes visszaesés. Nincs hash-cache alapú biztonsági döntés.

A fájl- és könyvtárútvonalak junction/symlink ellenőrzést kapnak. Ez nem azonos felhasználóként futó támadóval szembeni kernelhatár: a saját fiók kódot, mutatót vagy régi aláírt metaadatot is módosíthat. A visszaminősítési védelem a beépített minimum és az aktív aláírt kiadás alapján működik; a szerver kötelező minimumverziója továbbra is szükséges. Teljes, áramkimaradást szimuláló tartóssági teszt nem történt.

A megszakadt staging és korábbi kiadások szándékosan megmaradnak; automatikus takarítás nincs ebben a csomagban. A hálózati feltöltéskor először az új `files/*.pack` tartalmakat tedd elérhetővé, majd a manifest és aláírás párosát szerveroldali atomikus aktiválással. A régi csomagokat ne töröld folyamatban lévő letöltések közben. A helyi publikálás sem törli őket.

## Ellenőrzés

```text
npm test
native\bootstrap\build.cmd
npm run test:native
npx electron-builder --win --x64 --dir
```

A JavaScript-tesztek hibás aláírást/kulcsot/metaadatot, verziósorrendet, válaszméretet, HTTPS-követelményt, munkamenetlejáratot és tokenrotációt, indítási elutasítást, párhuzamos indítást, heartbeat-visszavonást és IPC-küldőt ellenőriznek.

A natív teszt külön, ideiglenes tesztkulccsal fordul; nem használja az éles privát kulcsot. Ellenőrzi a Node-aláírás CNG-validálását, tiltott útvonalakat, kicsomagolási korlátot, kezdeti aktiválást, félbeszakadt letöltést, offline integritást és visszaminősítést. A teszttranszport kizárólag a tesztbuildben szerepel, éles hálózati forgalom nincs. A tesztkönyvtár helyét kiírja.

A teljes szerver/FiveM integráció, valódi TLS-konfiguráció, kódaláírás és áramszünet/megtelt lemez/zárolt könyvtár tesztelése az élesítés előtt szükséges. A 2.0.0-s kiadás sorszáma 2; az új bootstrapper képes olvasni egy korábbi, aláírt kiadás metaadatát a frissítéshez, de a beépített minimum alatti alkalmazást offline nem indítja el. Ezt külön natív frissítési teszt ellenőrzi.

## Második javítási csomag

### Csatornák és helyi adatok

A csatornák már az Electron saját beállításait, böngészőadatait, naplóit, képernyőképeit és példányzárját is elkülönítik: `%APPDATA%\fayRPG-<channel>`. A helyi fejlesztői futás külön `-local` utótagot kap; a korábbi beállítások nem kerülnek át automatikusan. Az automatikus indítás regisztrációjának neve és a bootstrapper parancsikonja csatornánként különbözik. A csatorna a felületen is látható.

A mobilfotó-fogadó portja stable/beta/dev esetén 40120/40121/40122; helyi fejlesztésnél 40130/40131/40132. A hozzá tartozó mobilresource portját ugyanígy kell beállítani. Ez továbbra is külön képfogadó, nem hitelesített anticheat-csatorna; a meglévő mobilprotokollt nem cserélte le ez a csomag.

### Indítás és hitelesítési állapot

Az indítás állapotai külön érkeznek a renderernek: `checking`, `authenticating`, `starting`, `waiting-process`, `process-detected`, `process-unknown`, `error`, `idle`. A `process-detected` kizárólag a FiveM folyamat észlelését jelenti. A sikeres szervercsatlakozáshoz nincs még hitelesített visszajelzés, ezért a felület nem állítja, hogy a játékos a szerveren játszik. A futó FiveM melletti launcher-újraindítás új hitelesítést igényel.

Indítás előtt a Windows összevont `fivem://` protokollbejegyzésének végrehajtható útvonalát összevetjük a kiválasztott telepítéssel; eltérés vagy hiány esetén nincs shell-indítás. A launcher nem írja át automatikusan a protokollregisztrációt. A célcím formátumát és portját is ellenőrzi. A folyamatlista hibája nem kerüli meg a 90 másodperces indítási határidőt, és bizonytalan folyamatállapotnál nincs cache-törlés.

### Külső oldalak és hírek

A böngészőben megnyitható URL-ek csak HTTPS-t használhatnak, bejelentkezési adat és nem szabványos port nélkül. Alapértelmezetten a `config.links` címeinek pontos originje engedélyezett; további helyek a `config.externalOrigins` listába kerülhetnek. Egy hasonló nevű aldomain vagy másik domain nem kap automatikusan engedélyt. A távoli hírek nem bővíthetik ezt a listát.

A hírforrás `config.newsUrl`, vagy a beállított HTTPS hitelesítési alapcím `/news` végpontja. Ha egyik sincs, helyi hírek jelennek meg; nincs HTTP-visszaesés. A képek a hírforrás originjéről vagy a `config.newsImageOrigins` listáról jöhetnek. A gyorsítótárazott hírek is újra ellenőrzésen mennek át. A renderer tartalombiztonsági szabályzata sem enged HTTP-képeket.

### HWID és alkatrészcsere

A korábbi serial nem kerül automatikusan lecserélésre. A natív `native-v1`, a `wmi-v1` és a gyenge `machine-v1` külön `identityScheme` mezőt kap: a fallback-váltást nem szabad automatikusan új gépnek vagy csalásnak tekinteni. A minőség a beállításokban is látható. A natív kimenet egyetlen JSON-üzenet lehet, ellenőrzött mezőkkel.

A schema-2 komponensek: `smbios`, `board`, `system`, `cpu`, `systemDisk` (csak az elérhetők). Minden komponens SHA-256 hash-e a `fay-hwid-component-v2|<nev>|<normalizalt ertek>` anyagból készül; normalizálás: szélső whitespace levágása, belső whitespace összevonása, nagybetűsítés. A natív kódban a rendszerlemez a Windows-kötet lemezkiterjedése alapján azonosított, a régi serialban a korábbi PhysicalDrive0-marad kompatibilitási okból. BIOS-verzió és MAC nincs az új komponensek között, de a régi serial továbbra is változhat miattuk. A WMI-komponensek forrása eltérhet; a CPU-adat például nem feltétlenül azonos formátumú. A WMI és natív forrás közötti egyezést a szervernek forrásérzékenyen kell kezelnie.

A hash-ek továbbra is tartós azonosítók, nem anonim vagy hitelesített adatok. Nincsenek komponensenkénti nyers hardveradatok a kérésben vagy a naplóban. A komponensenkénti adatkezelést a szerveroldali adatkezelésben is figyelembe kell venni.

A szerveroldali átállásnál a meglévő, igazolt játékoshoz kötést meg kell őrizni. Részleges eltérés esetén külön csere- vagy helyreállítási folyamat szükséges; a kliensadat önmagában nem oldhat fel tiltást. A resource konzolos, egyszeri, 10 perces jóváhagyást támogat az ellenőrzött serial-váltáshoz; másik license tulajdonjogát nem írja át. Részletek a resource telepítési útmutatójában.

### További ellenőrzések

`npm test` most a címellenőrzést, hírforrás-visszaesést, csatornaazonosságokat, protokollútvonalat, indítási határidőt, bizonytalan állapotú cache-törlést és HWID-üzeneteket is teszteli. Az `npm run test:native` a natív komponenshash-ek JavaScripttel egyező normalizálását, a csonka SMBIOS-rekordokat és hibás lemezleírókat is ellenőrzi. Az `npm run build:app` a HWID-segédprogramot is újrafordítja a csomagolás előtt.
