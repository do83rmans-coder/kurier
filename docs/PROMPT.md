# Prompt: aplikacja „Kurier”

Zbuduj działającą aplikację webową na telefon o nazwie **Kurier**. Pomaga listonoszowi zamienić posortowane kupki listów w trasę, przebiec ją z GPS-em i mieć pod ręką kody do klatek. Otwieram ją z linku, bez sklepu z aplikacjami. Cały interfejs jest po polsku.

## Kto i jak jej używa

Jestem listonoszem i roznoszę listy, biegając. Przed wyjściem układam je ulicami, potem numerami bloków, potem mieszkaniami. Powstają kupki: **jedna kupka = jeden blok lub budynek**. Podjeżdżam autem, zostawiam je, obiegam okolicę, wracam do auta i jadę dalej.

W biegu mam zajęte ręce i patrzę na telefon przez sekundę. Ekran trasy musi więc być czytelny w słońcu, mieć duże przyciski i dać się obsłużyć jednym kciukiem.

## Przebieg pracy

### 1. Dodawanie kupek

- Skanuję tylko wierzchni list z kupki. Aplikacja odczytuje z niego ulicę lub osiedle i numer budynku, np. „os. Słoneczne 10”.
- Numer mieszkania pomija. Jeden skan dodaje **cały blok ze wszystkimi klatkami**; nie skanuję osobno klatek A, B, C, D, E.
- Podgląd z aparatu działa w aplikacji. Jeśli przeglądarka na to nie pozwala, jest przycisk „Zrób lub dodaj zdjęcie”.
- Na kopercie jest też nadawca. Aplikacja ma wybrać adresata, a przy wątpliwości pokazać oba adresy do wyboru.
- Po odczycie widzę adres dużą czcionką i przyciski „Dodaj” oraz „Popraw”. Po dodaniu aparat jest od razu gotowy na następną kupkę.
- Adres mogę też wpisać ręcznie, z podpowiedziami z wcześniej używanych ulic. Ta droga musi być tak samo szybka, bo odczyt czasem zawiedzie.
- Ten sam blok zeskanowany drugi raz nie tworzy duplikatu.
- Miejscowość ustawiam raz. Adres, którego nie da się znaleźć na mapie, jest wyraźnie oznaczony i mogę wskazać go palcem.

### 2. Układanie trasy

- Przycisk „Ułóż trasę” ustala kolejność budynków z najkrótszą sumą drogi pieszo, a nie w linii prostej, jeśli dane o drogach pieszych są dostępne.
- Trasa zaczyna się i kończy przy aucie.
- Gdy punkty są za daleko od siebie, aplikacja dzieli je na **sektory**: jeden sektor to jedna pętla z jednego miejsca parkowania. Dla każdego pokazuje liczbę budynków, długość pętli i proponowane miejsce postoju.
- Maksymalną długość pętli mogę zmienić w ustawieniach. Domyślnie 3 km.
- Mogę ręcznie zmienić kolejność i przenieść budynek do innego sektora.

### 3. Bieg

- „Zacznij trasę” włącza GPS i pokazuje mapę: moją pozycję, linię trasy, numerowane budynki i auto.
- **Podświetlenie trasy:** odcinek do następnego budynku to gruba, jaskrawa linia z delikatnie płynącym światłem w kierunku biegu. Dalsza część trasy jest cieńsza i spokojniejsza, a przebyta znika. Droga do auta ma osobny kolor.
- Cały obrys następnego bloku, od pierwszej do ostatniej klatki, świeci na mapie. Gdy jestem przy nim, zmienia kolor i lekko pulsuje. Zrobione bloki są szare z ptaszkiem. Obrysy pochodzą z danych mapy; gdy obrysu brakuje, podświetl punkt adresu.
- Mapa podąża za mną i obraca się w kierunku biegu. Gdy zboczę z trasy, linia do następnego budynku wyznacza się od nowa.
- Następny budynek jest zawsze na wierzchu: adres, odległość, kody do klatek.
- Gdy zbliżę się na około 35 m, karta budynku sama się podświetla i pokazuje kody wszystkich klatek dużą czcionką. Gdy blisko są dwa budynki, pierwszeństwo ma następny na trasie, a drugi jest dostępny jednym dotknięciem.
- Budynek odhacza się sam, gdy byłem przy nim, a potem się oddaliłem. Samo przebiegnięcie obok nie może go odhaczyć, więc uwzględnij czas pobytu i dokładność GPS. Jest też duży przycisk „Zrobione” oraz „Cofnij”.
- Odwiedzone budynki szarzeją z ptaszkiem, a ślad do nich znika. Zostaje tylko trasa do pozostałych.
- Mogę pominąć budynek i wrócić do niego później.
- Ekran nie gaśnie podczas trasy, jeśli telefon na to pozwala.
- Zamknięcie lub odświeżenie strony nie kasuje postępu.

### 4. Auto

- Przycisk „Tu zostawiłem auto” zapisuje moją pozycję. Mogę ją poprawić na mapie.
- „Wróć do auta” w każdej chwili pokazuje drogę powrotną i odległość.
- Po skończeniu sektora aplikacja prowadzi do auta, a potem proponuje następny sektor z przyciskiem otwierającym nawigację samochodową w Mapach Google.

### 5. Kody do klatek

- Po dotknięciu adresu widzę listę klatek z kodami albo informację „Nie mamy tu kodu” i przycisk „Dodaj kod”.
- Klatki dodaję sam (A, B, C lub 1, 2, 3). Każda ma kod i krótką notatkę, np. „domofon nie działa, wejście od podwórka”.
- Edycja jest możliwa także w trakcie trasy. Kod zapisuje się na stałe i pojawia przy każdej następnej wizycie.
- Osobny ekran „Baza kodów” pozwala wyszukiwać i edytować wszystkie zapisane budynki.
- Nie wymyślaj kodów, nawet przykładowych. Baza startuje pusta.

## Dane i prywatność

- W pierwszej wersji nie ma logowania. Kody, trasy i postęp są zapisane w moim telefonie.
- Kody nie mogą trafić do kodu strony, repozytorium ani adresu linku. Kto otworzy ten sam link na innym telefonie, widzi pustą aplikację.
- Dodaj eksport i import kopii zapasowej do pliku, bo wyczyszczenie przeglądarki skasowałoby bazę.
- Zdjęcia listów przetwarzaj w telefonie i od razu usuwaj. Nie zapisuj nazwisk ani numerów mieszkań i nie wysyłaj zdjęć na zewnątrz.
- Do usług mapowych wysyłaj tylko to, co konieczne: adresy budynków i współrzędne, nigdy kody.
- Oddziel zapis danych od reszty aplikacji, żeby później dało się dodać konta i wspólną bazę dla wielu kurierów.

## Bezpieczeństwo

To wymagania obowiązkowe od pierwszej wersji, a nie dodatek na koniec.

- **Szyfrowanie w telefonie:** kody, notatki, adresy, trasy, pozycja auta i zapamiętane wyniki map są w pamięci telefonu tylko w postaci zaszyfrowanej (Web Crypto, AES-GCM, nowy losowy IV przy każdym zapisie). Nie pisz własnych algorytmów.
- **Klucz:** losowy klucz danych jest zabezpieczony jednocześnie PIN-em (co najmniej 6 cyfr, wolne wyprowadzanie klucza z losową solą) i nieeksportowalnym kluczem urządzenia. PIN-u ani odszyfrowanego klucza nigdy nie zapisuj.
- **Blokada:** PIN przy otwarciu i po dłuższym czasie w tle, z ustawianym limitem. Podczas aktywnej trasy blokada nie może przeszkadzać w biegu, więc ma dłuższy, osobny limit. Po błędnych próbach rośnie czas oczekiwania. Jest przycisk „Zablokuj teraz” i „Usuń wszystkie dane”. Przy zakładaniu PIN-u uprzedź, że bez niego i bez kopii danych nie da się odzyskać.
- **Kopia zapasowa:** plik zawsze zaszyfrowany osobnym, długim hasłem. Nie ma eksportu otwartym tekstem. Import sprawdza format i niczego nie nadpisuje przy błędnym haśle lub uszkodzonym pliku.
- **Ruch sieciowy:** ścisła polityka CSP z listą wyłącznie potrzebnych usług mapowych. Żadnych skryptów, czcionek ani analityki z zewnątrz; biblioteki i pliki odczytu tekstu są częścią aplikacji. Zapytania bez nagłówka Referer.
- **Co wychodzi z telefonu:** tylko adres lub współrzędne budynku potrzebne do mapy i trasy. Nigdy kody, notatki, zdjęcia, nazwiska ani numery mieszkań. Opisz to jasno na ekranie „Prywatność”, także to, że usługi mapowe widzą te zapytania i adres IP.
- **Wycieki boczne:** żadnych danych w adresie strony, konsoli, tytule karty, powiadomieniach ani w pamięci podręcznej service workera. Gdy aplikacja schodzi w tło, zasłoń kody.
- **Wstrzyknięcia:** tekst z odczytu zdjęcia, z usług adresowych, notatek i importu wyświetlaj wyłącznie jako tekst, nigdy jako HTML.
- **Wspólna domena:** inne strony z tego samego konta GitHub Pages mają tę samą domenę i mogą sięgnąć do pamięci przeglądarki. Dlatego nic nie może w niej leżeć niezaszyfrowane. Opisz w README, że własna domena usuwa to ryzyko.
- **Repozytorium:** przypięte wersje zależności, akcje GitHub przypięte do pełnych identyfikatorów commitów, minimalne uprawnienia, `npm audit` w testach publikacji.
- **Dowód:** testy automatyczne sprawdzają, że w pamięci przeglądarki nie ma kodu ani adresu otwartym tekstem, że zły PIN i złe hasło nie otwierają danych oraz że w żadnym zapytaniu sieciowym nie ma kodu ani notatki. Na koniec zrób osobny przegląd bezpieczeństwa i napraw znalezione problemy.
- Nie obiecuj „stuprocentowego bezpieczeństwa”. Opisz w README, przed czym aplikacja chroni, a przed czym nie, np. przed kimś, kto trzyma odblokowany telefon.

## Wymagania techniczne

- Aplikacja webowa instalowalna na ekranie początkowym (PWA), działająca w Safari na iPhonie i w Chrome na Androidzie, pod adresem HTTPS. Bez HTTPS nie działa aparat ani GPS.
- Odczyt tekstu w przeglądarce, z polskimi znakami. Wynik dopasowuj do znanych ulic, żeby poprawiać literówki.
- Źródła danych, bez kluczy i opłat:
  - **Adresy budynków:** państwowa usługa GUGiK (`https://services.gugik.gov.pl/uug/`, `request=GetAddress`, `srid=4326`). Sprawdzaj warianty „os.” i „Osiedle”. Zapas: wyszukiwarka oparta na OpenStreetMap.
  - **Mapa:** OpenFreeMap (dane OpenStreetMap) wyświetlana przez MapLibre GL JS.
  - **Drogi piesze:** `https://routing.openstreetmap.de/routed-foot/` – `table` do odległości między budynkami, `route` do przebiegu linii.
  - **Google Maps** tylko jako przycisk „Nawiguj autem”. Nie pobieraj danych ani map z Google.
- Sprawdź aktualne limity i zasady tych usług, zapisuj wyniki w telefonie i nie wysyłaj zapytań seriami.
- Gdy usługa tras nie odpowiada, licz kolejność z odległości w linii prostej i powiedz mi o tym na ekranie.
- Przy słabym internecie rozpoczęta trasa, kody i odhaczanie nadal działają.
- Strona w przeglądarce nie śledzi GPS-u przy zablokowanym ekranie. Po odblokowaniu ma od razu wznowić pracę z aktualną pozycją.
- Brak zgody na aparat lub lokalizację ma dać jasny komunikat, jak ją włączyć, a reszta aplikacji ma działać dalej.

## Wygląd

Proste narzędzie do pracy w terenie, z trzema zakładkami: **Listy**, **Trasa**, **Kody**. Wysoki kontrast, duże cyfry kodów, przyciski w zasięgu kciuka, tryb jasny i ciemny. Bez ekranu powitalnego i ozdobników.

## Poza pierwszą wersją

Konta i wspólna baza kodów, polecone i awiza, statystyki, śledzenie w tle, wersja do sklepów z aplikacjami.

## Kiedy jest gotowe

Przetestuj na ekranie wielkości telefonu, z symulowaną pozycją GPS, i napisz wprost, czego nie dało się sprawdzić bez prawdziwego telefonu:

1. Dodaję co najmniej 10 budynków, część ze zdjęcia, część ręcznie, w dwóch oddalonych miejscach.
2. Powstają co najmniej dwa sektory z sensowną kolejnością.
3. Zapisuję miejsce auta i zaczynam trasę.
4. Po podejściu do bloku widzę jego kody lub „Nie mamy tu kodu”, dodaję kod, a po odświeżeniu strony nadal tam jest.
5. Po odejściu budynek jest odhaczony, a samo przebiegnięcie obok innego go nie odhacza.
6. Powrót do auta działa w połowie i na końcu trasy.
7. Eksport i import kopii odtwarza bazę kodów.
8. Wszystkie testy z rozdziału „Bezpieczeństwo” przechodzą.

Na koniec daj mi link do otwarcia na telefonie i krótką instrukcję pierwszego uruchomienia.
