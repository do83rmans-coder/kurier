# Kurier

Aplikacja webowa na telefon dla listonoszy: skan kupek listów, najkrótsza trasa piesza z podziałem na sektory, prowadzenie po GPS, kody do klatek i powrót do auta.

**Aplikacja:** https://do83rmans-coder.github.io/kurier/

Pełna specyfikacja: [docs/PROMPT.md](docs/PROMPT.md)

## Pierwsze uruchomienie

**iPhone (Safari):** otwórz link, dotknij Udostępnij → „Do ekranu początkowego”, otwórz Kuriera z nowej ikony i dopiero tam załóż PIN. Aplikacja z ekranu początkowego ma osobną bazę niż Safari.

**Android (Chrome):** otwórz link, menu ⋮ → „Dodaj do ekranu głównego” → „Zainstaluj”, otwórz z ikony i załóż PIN.

Potem: miejscowość → skan lub wpisanie kupek → „Ułóż trasę” → „Zacznij trasę” → „Tu zostawiłem auto”. Zgódź się na aparat i dokładną lokalizację. Po wpisaniu pierwszych kodów zrób kopię: Ustawienia → „Zrób kopię”.

## Bezpieczeństwo

Aplikacja nie ma serwera ani kont. Dane są tylko w telefonie.

- Kody, notatki, adresy, trasy, pozycja auta i wyniki map są zapisane jako AES-GCM (Web Crypto), z nowym IV przy każdym zapisie.
- Losowy klucz danych jest zawinięty kluczem, do którego potrzeba naraz PIN-u (PBKDF2-SHA-256, milion iteracji, losowa sól) i nieeksportowalnego klucza urządzenia (HMAC). PIN i odszyfrowany klucz nie są zapisywane.
- Kopia zapasowa jest zawsze zaszyfrowana osobnym hasłem (co najmniej 12 znaków). Import sprawdza całą zawartość, zanim cokolwiek zmieni.
- CSP dopuszcza połączenia tylko z GUGiK, Photon, routing.openstreetmap.de i OpenFreeMap. Biblioteki i pliki odczytu tekstu są częścią aplikacji. Zapytania idą bez nagłówka Referer.
- Pamięć podręczna do pracy bez internetu zawiera wyłącznie pliki aplikacji.

### Przed czym chroni

- Odczytaniem bazy z plików telefonu lub przeglądarki bez PIN-u.
- Podejrzeniem przez inną osobę, gdy aplikacja jest zablokowana lub w tle.
- Wyciekiem kodów przez link, repozytorium, zapytania sieciowe lub zgubiony plik kopii (o ile hasło jest dobre).

### Przed czym nie chroni

- Przed kimś, kto trzyma telefon z odblokowaną aplikacją, i przed złośliwym oprogramowaniem w telefonie.
- Przed odgadnięciem krótkiego PIN-u przez kogoś, kto może uruchamiać własny kod w tej przeglądarce. Rosnące czekanie po błędnych próbach działa w aplikacji, ale taki ktoś je ominie. Skraca je też przestawienie zegara w ustawieniach telefonu. Dłuższy PIN bardzo pomaga.
- **Wspólna domena:** wszystkie strony GitHub Pages jednego konta mają tę samą domenę i mogą sięgnąć do pamięci przeglądarki, także podmienić zapisane pliki aplikacji. Dlatego nic nie leży tam otwartym tekstem, a na tym koncie nie należy publikować innych stron z niezaufanym kodem. **Własna domena usuwa to ryzyko.**
- Przed przejęciem konta GitHub, z którego publikowana jest aplikacja.
- Usługi mapowe widzą adresy lub współrzędne budynków, przybliżoną pozycję po zboczeniu z trasy i adres IP. Szczegóły są w aplikacji: Ustawienia → Prywatność.
- PIN-u ani hasła kopii nikt nie odzyska.

## Usługi i ich zasady (sprawdzone 23.12.2026)

| Usługa | Do czego | Zasady |
|---|---|---|
| [GUGiK UUG](https://services.gugik.gov.pl/uug/) | adresy budynków | bez klucza; opublikowanych limitów nie znaleziono, więc najwyżej ok. 3 zapytania na sekundę |
| [Photon](https://photon.komoot.io/) | zapas dla adresów | „fair use”, duży ruch jest spowalniany; 1 zapytanie na sekundę |
| [FOSSGIS OSRM](https://routing.openstreetmap.de/about.html) | drogi piesze | najwyżej 1 zapytanie na sekundę, bez dużego ruchu, wymagane podanie źródła |
| [OpenFreeMap](https://openfreemap.org/) | mapa i obrysy | bez limitu i klucza, wymagane podanie źródła |

Nominatim nie jest używany: jego regulamin wyklucza takie zastosowanie. Te usługi wystarczą dla jednej osoby lub małej grupy; przy wielu kurierach potrzebny będzie własny serwer tras.

## Praca nad kodem

```bash
npm ci
npm run dev
```

- `npm run check`: testy logiki i budowanie.
- `npm run e2e`: pełny dzień pracy w Chrome na ekranie telefonu z symulowanym GPS-em i zmyślonym miastem (po `npm run build`).

Każdy push do `main`, który przejdzie testy i `npm audit`, publikuje aplikację.

| Folder | Zawartość |
|---|---|
| `src/data` | sejf (szyfrowanie, PIN), kopia zapasowa, `Repository`, czyli miejsce na przyszłe konta |
| `src/logic` | adresy, trasa, sektory, odhaczanie; bez interfejsu i sieci |
| `src/services` | GUGiK, trasy, odczyt tekstu, GPS |
| `src/app`, `src/ui` | stan i ekrany |

Repozytorium jest publiczne: nie dodawaj do niego kodów, zdjęć listów, prawdziwych adresów ani kopii zapasowych.
