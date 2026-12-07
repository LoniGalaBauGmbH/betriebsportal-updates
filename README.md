# Betriebsportal – Update-Kanal

Diese Ablage enthält nur die signierten Update-Pakete für das Betriebsportal. Jede Installation fragt regelmäßig die
neueste Veröffentlichung ab und installiert ausschließlich Pakete mit gültiger Signatur.

- `channel/` – das aktuelle Update (`update.json` + Paket, ggf. Installer-Teile, Mac-Programmpaket und Server-Starter).
  Ein Push in diesen Ordner startet die Prüfungen auf echtem Windows, Mac und Linux-Server; nur wenn alle bestehen, entsteht
  die Veröffentlichung.
- `server/install.sh` – Einrichtung eines eigenen Servers. Richtet auch die nächtliche, signaturgeprüfte Aktualisierung des
  Server-Starters ein (`betriebsportal-starter.timer`). Bereits eingerichtete Server: das Skript einmal erneut ausführen.
- **Releases** – alle veröffentlichten Versionen. Der Windows-Installer (`Betriebsportal-Setup-<Version>.exe`) wird der
  jeweiligen Veröffentlichung von Hand hinzugefügt (er ist für eine Git-Ablage zu groß).

Quellcode und Signaturschlüssel liegen nicht hier.
