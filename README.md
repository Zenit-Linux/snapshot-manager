# Snapshot Manager

Menedżer snapshotów **btrfs** dla Zenit Linux, napisany w **Z#**. Inspirowany snapperem i narzędziami z Garudy.

- **W tle** — timer systemd co godzinę robi snapshot i usuwa za stare (limity godzinowe/dzienne/tygodniowe/miesięczne/roczne).
- **CLI** — `snapshot-manager list | create | modify | delete | rollback | cleanup | status …`
- **GUI** — `snapshot-manager gui` otwiera lokalną stronę w przeglądarce (Z# nie ma natywnego toolkitu GUI).
- **Rollback** — „zrób z tego snapshotu mój system" (działa po restarcie), z automatycznym snapshotem bezpieczeństwa.
- Układ katalogu snapshotów i `info.xml` są **zgodne ze snapperem**, więc `grub-btrfs` pokaże te snapshoty w menu GRUB.

## Instalacja

Wymaga interpretera `zsi` (Z#), `btrfs-progs`, `systemd`; dla GUI opcjonalnie `polkit` (pkexec).

```sh
sudo ./install.sh --enable      # instaluje, tworzy konfigurację "root" i włącza timer
snapshot-manager status
```

`--enable` wykonuje to samo, co ręcznie: `snapshot-manager create-config root /` oraz
`systemctl enable --now snapshot-manager.timer`. Odinstalowanie: `sudo ./install.sh --uninstall`.

## Wymagany układ subwolumenów

Dla rollbacku typu **swap** (płaski układ `@`, jak Garuda/Arch/Ubuntu) katalog snapshotów musi być **osobnym
subwolumenem**, zamontowanym poza zastępowanym `@`:

```
@            →  /               fstab: subvol=/@
@home        →  /home
@snapshots   →  /.snapshots     fstab: subvol=/@snapshots
```

Program sprawdza to przed rollbackiem i odmawia, jeśli `.snapshots` leży wewnątrz `@`. Układ openSUSE
(domyślny subwolumen, bez `subvol=` w fstab) działa w trybie **set-default**. Tryb wybierany jest automatycznie
na podstawie `/etc/fstab` (`--mode swap|set-default` wymusza).

## Użycie

```sh
sudo snapshot-manager create -d "przed aktualizacją"          # nowy snapshot
sudo snapshot-manager create -d "ważne" -C number -i          # -C: algorytm czyszczenia, -i: ważny
snapshot-manager list                                         # lista (* = z niego działa system, ! = ważny)
sudo snapshot-manager modify 12 -d "nowy opis"
sudo snapshot-manager delete 3 5-8
sudo snapshot-manager rollback 12                             # pokaże plan i zapyta o potwierdzenie
sudo snapshot-manager rollback 12 --dry-run                   # tylko plan
sudo snapshot-manager cleanup [number|timeline|space|all]
sudo snapshot-manager -c home create -d "home"                # inna konfiguracja (-c)
sudo snapshot-manager create-config home /home                # nowy subwolumen
sudo snapshot-manager gui                                     # GUI w przeglądarce
```

### Jak działa rollback

1. Powstaje snapshot bezpieczeństwa „Przed rollbackiem do #N".
2. **swap:** montowany jest korzeń btrfs, ze snapshotu powstaje zapisywalna kopia, a nazwy są zamieniane:
   `@ → @.before-rollback-<data>`, kopia → `@`. Nazwa `@` się nie zmienia, więc `fstab` i GRUB działają bez zmian
   (opcja `subvolid=` w fstab nowego systemu jest usuwana automatycznie).
   **set-default:** powstaje zapisywalny snapshot i `btrfs subvolume set-default`.
3. Odświeżany jest GRUB (jeśli jest; `update_grub = false` wyłącza).
4. **Restart** uruchamia system ze snapshotu. Po restarcie poprzedni system jest usuwany automatycznie
   (`purge_old`); jego stan zachowuje snapshot bezpieczeństwa.

Zalecenie: trzymaj `/boot` wewnątrz cofanego subwolumenu — inaczej jądro nie jest cofane razem z systemem
(program ostrzega, gdy `/boot` jest osobnym montowaniem).

## Konfiguracja

`/etc/snapshot-manager/configs/<nazwa>.toml` (jeden plik na subwolumen). Wygenerowany plik jest opisany komentarzami.
Najważniejsze: `[timeline] limit_hourly/daily/weekly/monthly/yearly`, `[number] limit`, `[space] min_free_percent`
(awaryjne zwalnianie miejsca), `[rollback] mode`. Snapshoty z `cleanup = none` (ręczne) i `important` nigdy nie są
usuwane automatycznie.

## Hooki menedżerów pakietów

`install.sh` instaluje hooki **pacman** (`/usr/share/libalpm/hooks`) i **apt** (`/etc/apt/apt.conf.d`), które tworzą
parę snapshotów pre/post wokół transakcji (cleanup `number`). Hook używa konfiguracji `root` (`SM_HOOK_CONFIG` zmienia).

## Bezpieczeństwo GUI

Serwer działa jako root, więc: nasłuchuje tylko na `127.0.0.1`; adres startowy zawiera jednorazowy klucz wymieniany na
ciasteczko `HttpOnly; SameSite=Strict`; sprawdzany jest nagłówek `Host` (DNS rebinding) i `Origin`; każde żądanie POST
wymaga tokena CSRF; strona używa wyłącznie `textContent` (opisy snapshotów to dane użytkownika) i CSP bez inline-skryptów.
Adres z kluczem jest wypisywany na stderr terminala; przy starcie z menu pkexec pyta o hasło.

## Testy

```sh
cd tests && zsi unit.zsharp          # 22 testy czystej logiki (cleanup, info.xml, konfiguracja)
sudo sh tests/e2e.sh                 # 21 testów na prawdziwym btrfs (obraz loop): snapshoty, cleanup, rollback swap
```

## Ograniczenia (v0.1)

- Brak algorytmu `empty-pre-post` i porównywania snapshotów (`status`/`diff` ze snappera).
- Zagnieżdżone subwolumeny wewnątrz `@` nie wchodzą do snapshotu — program ostrzega przed rollbackiem.
- Restart po rollbacku jest ręczny; `systemd-boot`/inne bootloadery niż GRUB nie są odświeżane (nie jest to potrzebne dla trybu swap).
- Komunikaty programu są po polsku.
- Ścieżka `pkexec` (start GUI z menu zwykłego użytkownika) nie była testowana w środowisku bez pulpitu; GUI przez `sudo` tak.
