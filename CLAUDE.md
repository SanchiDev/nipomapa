# NipoMapa

Mapa y directorio de cultura japonesa en España. Arquitectura y puesta en marcha: `README.md` y `docs/ARQUITECTURA.md`. Responde siempre en español.

## Comandos

- **`/alta "Nombre, Ciudad"`**: investiga uno o varios sitios concretos, redacta su ficha y la guarda en `/admin/pendientes`. Nunca publica. Con `--simular` no guarda.
- **`/descubrir "temática y ciudad"`** o **`/descubrir huecos`**: busca sitios auténticos que faltan y propone un máximo de 5. No guarda nada: lo que Álvaro elija pasa por `/alta`.

Sus instrucciones están en `.claude/skills/alta/SKILL.md` y `.claude/skills/descubrir/SKILL.md`, y valen para la terminal, la app y la nube. No las copies a `.claude/commands/`: con el mismo nombre manda la skill y la copia se quedaría vieja. Las skills homónimas de la cuenta de claude.ai solo remiten a estos archivos.

Los dos comandos cruzan con publicados, pendientes, archivados y cerrados, y para eso necesitan el `.env` del PC de Álvaro. Sin claves se paran con «CRUCE INCOMPLETO»: en la nube, ejecuta los scripts en su PC.
