# Kurier – zasady pracy

- Specyfikacja: `docs/PROMPT.md`. Interfejs i dokumentacja po polsku.
- Vite + TypeScript, bez backendu. `base` to `/kurier/` (GitHub Pages).
- Przed commitem: `npm run check`. Push do `main` publikuje aplikację.
- Repo jest publiczne. Żadnych prawdziwych kodów do klatek, zdjęć listów, nazwisk ani adresów z pracy użytkownika, także w testach i zrzutach ekranu. W testach używaj zmyślonych danych.
- Żadnych płatnych usług ani kluczy API w kodzie.
- Logika (trasa, sektory, odhaczanie, odczyt adresu) oddzielona od interfejsu i pokryta testami.
- Rozdział „Bezpieczeństwo” w specyfikacji jest obowiązkowy. Nie osłabiaj go dla wygody; niczego z danych użytkownika nie zapisuj otwartym tekstem i nie loguj.
