# Guía de usuario de Takeproof

## Descripción general

Takeproof ejecuta las pruebas de Playwright existentes en su equipo y genera evidencias listas para adjuntar a un ticket: capturas de pantalla, vídeos MP4 H.264 compactos, diagnóstico de fallos en lenguaje claro y resúmenes HTML autónomos que se abren directamente desde el disco sin solicitudes de red externas.

Takeproof funciona de manera local desde la línea de comandos o mediante una interfaz web local que escucha exclusivamente en `127.0.0.1`. Nunca modifica los archivos del proyecto objetivo durante la generación de evidencias, nunca solicita ni almacena contraseñas y nunca aplica una reparación de selector sin la aprobación explícita de una persona sobre el cambio exacto.

## Instalación

Requisitos previos:

- Node.js `22.22.3+`, `24.15.0+` o `26+`.
- Un proyecto de Playwright existente (`@playwright/test` `1.50.0` o superior para evidencias y diagnóstico; `1.60.0` o superior con `locator.normalize()` para reparación de selectores) con sus propias dependencias y navegadores instalados.

Instale el paquete empaquetado de forma global y verifique el comando:

```bash
npm install -g ./dist/takeproof-0.1.0.tgz
takeproof --version
takeproof --help
```

Takeproof declara `ffmpeg-static` como dependencia opcional para la compresión MP4 H.264. Detrás de un proxy corporativo o en un entorno sin conexión, instale sin dependencias opcionales y coloque un binario `ffmpeg` compatible con H.264 en `PATH`, indíquelo con `--ffmpeg` o configúrelo en Ajustes:

```bash
npm install -g --omit=optional ./dist/takeproof-0.1.0.tgz
```

Si no hay ningún binario `ffmpeg` compatible con H.264 disponible, Takeproof sigue ejecutándose y entrega los vídeos grabados en formato `.webm` con el aviso explícito `webm-fallback`.

## Generación de evidencias

Takeproof busca `playwright.config.*` en sentido ascendente desde `--tests` (o utiliza `--config`) y resuelve `@playwright/test` desde el proyecto objetivo. Ejecuta las pruebas con un archivo temporal junto a la configuración original, lo elimina al terminar o cancelar y mantiene la carpeta de trabajo de Playwright separada tanto del proyecto objetivo como de la carpeta de entrega.

Liste las pruebas coincidentes sin abrir ningún navegador, genere evidencias para todo el conjunto o filtre por ticket y tamaño máximo de vídeo:

```bash
takeproof list --tests ./tests
takeproof generate --tests ./tests --output ./evidence
takeproof generate --tests ./tests --output ./evidence --ticket TMA-101 --max-size 10
```

Comportamiento de la carpeta de entrega:

- Los identificadores de ticket se extraen primero de las etiquetas de la prueba o, en su defecto, del título completo mediante el patrón de ticket (predeterminado `[A-Z][A-Z0-9]+-\d+`). Las pruebas sin ticket se publican en `no-ticket/`.
- Cada carpeta de ticket contiene `summary.html` y una subcarpeta por cada prueba superada con `evidence.json`, capturas PNG ordenadas (`01-...png`, `99-final.png`) y `video.mp4` (1280x720, 12 fps, H.264 CRF 30 por defecto).
- Las pruebas fallidas se guardan únicamente bajo `<ticket>/_failed/` y nunca se mezclan con evidencias superadas ni se incluyen en la descarga ZIP del ticket.
- Si una prueba que tenía evidencias superadas falla en una ejecución posterior, sus evidencias anteriores se mueven a `<ticket>/_previous/`.
- `takeproof generate` nunca repara selectores, nunca reintenta con otro selector ni oculta fallos.

## Límites de captura e informe fiel

Takeproof informa exactamente de lo observado y no oculta ninguna limitación:

- **Detección de capturas:** Takeproof recoge la captura final automática de página completa, las imágenes adjuntadas con `testInfo.attach(...)` y los archivos PNG escritos dentro de `testInfo.outputPath(...)`. Las imágenes guardadas en rutas arbitrarias fuera de la carpeta de salida de la prueba no pueden detectarse.
- **Contextos de navegador propios:** Si una prueba crea su propio contexto con `browser.newContext()`, Playwright no graba vídeo automáticamente para ese contexto. Takeproof lo señala de forma explícita en la consola y en `summary.html`.
- **Reintentos y aserciones:** Las pruebas superadas solo tras un reintento y las pruebas sin ninguna aserción registrada se muestran explícitamente con avisos tanto en la consola como en `summary.html`.
- **Pruebas omitidas y fallo esperado:** Las pruebas con estado omitida y las marcadas como fallo esperado se contabilizan en el resumen y en la consola, y no generan carpetas de evidencias superadas.
- **Diagnóstico de fallos:** Cada fallo se clasifica (`not-found`, `ambiguous`, `not-visible`, `disabled`, `covered`, `unstable`, `assertion`, `navigation`, `session`, `timeout`, `browser`, `code` o `unknown`) con una explicación clara, un siguiente paso sugerido y el mensaje original de Playwright. Los fallos no reconocidos se informan como `unknown` sin adivinar la causa.

## Sesiones autenticadas

Takeproof nunca solicita, lee ni almacena contraseñas. En su lugar, usted inicia sesión manualmente en una ventana visible del navegador y Takeproof guarda el estado resultante (cookies, `localStorage`, `IndexedDB` y `sessionStorage`) bajo una sesión con nombre:

```bash
takeproof session login --tests ./tests --name admin --url https://app.example.com/login
takeproof session list
takeproof session check admin --tests ./tests
takeproof generate --tests ./tests --output ./evidence --session admin
takeproof session delete admin
```

Reglas importantes de seguridad y ciclo de vida:

- Los archivos de sesión se almacenan fuera de todo proyecto objetivo con permisos restringidos al usuario actual del sistema operativo y caducan automáticamente (12 horas por defecto).
- Cualquier persona con acceso a un archivo de sesión puede actuar con esa cuenta autenticada hasta que la sesión caduque o sea revocada. Elimine las sesiones al terminar y nunca las copie en un repositorio.
- `session list` muestra solo metadatos (nombre, proyecto, origen, fecha de creación y caducidad) y nunca muestra tokens ni cookies.
- Al ejecutar con `--session`, Takeproof comprueba la sesión antes de empezar, verifica que el origen de la sesión coincida con el origen objetivo, omite los proyectos de dependencia de inicio de sesión de Playwright y clasifica las redirecciones a la URL de inicio de sesión como `session`.

## Interfaz web local

Inicie la interfaz web local para seleccionar proyectos, gestionar sesiones, filtrar y ejecutar pruebas, revisar galerías de evidencias y vídeos, consultar el diagnóstico de fallos, revisar propuestas de reparación y editar ajustes desde el navegador:

```bash
takeproof web
takeproof web --port 4300 --no-open
```

Notas de seguridad y funcionamiento:

- El servidor escucha únicamente en `127.0.0.1` y muestra en la terminal una URL con un token de un solo uso. Al abrir esa URL, el token se intercambia una única vez por una cookie `HttpOnly` y `SameSite=Strict`.
- La interfaz no realiza solicitudes de red fuera de `127.0.0.1`.
- Solo puede haber una ejecución o reparación activa a la vez. Recargar el navegador recupera el progreso en directo y cancelar detiene la ejecución sin publicar evidencias parciales.
- El archivo ZIP de evidencias incluye únicamente evidencias superadas y `summary.html`, excluyendo `_failed` y `_previous`.

## Reparación de selectores

La reparación de selectores es estrictamente opcional y está separada de `generate`. Para guardar huellas de elementos en pruebas que se superan en el primer intento, ejecute con `--learn`. Cuando los selectores fallen posteriormente con `not-found` o `ambiguous`, ejecute `repair` para inspeccionar candidatos, probarlos en memoria y revisar propuestas:

```bash
takeproof generate --tests ./tests --output ./evidence --learn
takeproof repair --tests ./tests --ticket TMA-101
takeproof repair --list
takeproof repair --apply <proposal-id>
takeproof repair --discard <proposal-id>
```

Reglas de seguridad aplicadas por `repair`:

- Los candidatos se prueban en memoria sin modificar ningún archivo y deben superar 3 ejecuciones completas consecutivas de la prueba.
- Los nombres de candidatos con acciones sensibles (como eliminar, pagar, enviar, firmar o cancelar) y los candidatos de confianza baja requieren confirmación explícita antes de probarse.
- La reparación edita únicamente una expresión de localizador literal sobre la raíz de página; nunca modifica aserciones, datos de prueba, tiempos de espera ni orden de pasos, y muestra un aviso destacado si el mismo localizador se usa también en una aserción.
- Las propuestas se aprueban de una en una; no existe un botón para aceptar todas. Tras aplicar una propuesta, Takeproof ejecuta todas las pruebas afectadas y restaura el archivo original automáticamente si alguna prueba afectada falla.
- Si no se encuentra ningún elemento coincidente, Takeproof indica que esto puede reflejar un cambio real o un defecto en la aplicación.

## Idiomas y ajustes

Takeproof ofrece soporte en seis idiomas para la línea de comandos, la interfaz web y los resúmenes de evidencias: inglés (`en`), español (`es`), francés (`fr`), alemán (`de`), italiano (`it`) y portugués europeo (`pt`).

El idioma se determina en este orden: `--lang`, Ajustes guardados, idioma del sistema operativo o del navegador y, por último, `en`. Utilice `--evidence-lang` para elegir el idioma de `summary.html` de forma independiente. Los nombres de opciones, la salida `--json`, los códigos de salida (`0` superadas, `1` fallo de prueba o reparación no disponible, `2` error de uso, configuración o sesión, `3` error interno, `130` cancelada) y los mensajes originales de Playwright no se traducen:

```bash
takeproof generate --tests ./tests --output ./evidence --lang en --evidence-lang en
takeproof generate --tests ./tests --output ./evidence --ffmpeg /path/to/ffmpeg --json
```

Los Ajustes guardados (editables desde la interfaz web o en el archivo de ajustes del usuario) incluyen idioma de la interfaz, idioma del resumen de evidencias, patrón de ticket, cámara lenta (`300` ms por defecto), tamaño del área visible (`1280x720`), CRF de vídeo (`30`), tamaño máximo de vídeo, ruta personalizada de `ffmpeg`, canal de navegador predeterminado, puerto del servidor local (`4300`, efectivo al reiniciar) y duración de la sesión (`12` horas). Las opciones de línea de comandos prevalecen siempre sobre los Ajustes guardados en esa ejecución.
