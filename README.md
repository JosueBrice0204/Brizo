# Notes Ale — Diario Mágico, Tareas, Galería, Harry Potter y Biblia RVR 1960

Aplicación personal femenina con temática mágica de Hogwarts en tonos rosados (modo oscuro y modo claro), ceremonia del Sombrero Seleccionador (Casa Ravenclaw), tutorial guiado por personajes realistas, los 7 libros completos dentro de la app y la Biblia Reina-Valera 1960 completa offline con temática floral.

---

## 📱 Cómo ver en el teléfono y descargar el `.apk` desde GitHub

Como esta computadora no tiene instalados `Node.js`, `Java JDK` ni `Android Studio`, el repositorio incluye un flujo automático de **GitHub Actions** (`.github/workflows/main.yml`) que **compila el archivo `notes-ale.apk` en la nube** y lo deja listo para descargar directamente desde tu enlace web:

### Pasos para subir a GitHub y obtener el `.apk`:
1. Crea un repositorio nuevo en tu cuenta de **GitHub** (por ejemplo: `notes-ale`).
2. Sube el contenido de esta carpeta al repositorio (puedes usar GitHub Desktop o subir los archivos a la rama `main`).
   - *Nota:* La carpeta `Libros de Harry Potter/` con los PDFs pesados se ignora en `.gitignore` porque los libros ya están integrados y comprimidos en `js/data/books/`.
3. En tu repositorio de GitHub ve a **Settings → Pages**:
   - En **Build and deployment → Source**, elige **GitHub Actions**.
4. Ve a la pestaña **Actions** y espera ~3–5 minutos a que termine el flujo **Compilar APK y Publicar Notes Ale**.
5. ¡Listo! Cuando termine:
   - Al abrir tu enlace de GitHub Pages en el teléfono (`https://TU-USUARIO.github.io/notes-ale/descargar.html`), el botón **📲 Descargar App Android (.apk)** descargará `notes-ale.apk` directamente.
   - Si abres `https://TU-USUARIO.github.io/notes-ale/`, también puedes usarla al instante e instalarla como **App Web (PWA)** desde el menú de Chrome/Safari (*"Agregar a pantalla de inicio"*).

---

## 💻 Compilación local (opcional si instalas Android Studio)
Si en el futuro instalas **Node.js**, **Java 17** y **Android Studio** en tu PC:
```bash
npm install
npm run prepare:www
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
```
El APK generado quedará en `android/app/build/outputs/apk/debug/app-debug.apk`.
