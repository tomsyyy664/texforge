# ⚗ TeXForge — Guía de instalación completa

## Paso 1 — Instalar Node.js

1. Ve a https://nodejs.org
2. Descarga la versión **LTS** (la recomendada)
3. Ejecuta el instalador y sigue los pasos (Next → Next → Install)
4. Para verificar que se instaló bien, abre **PowerShell** o **Símbolo del sistema** y escribe:
   ```
   node --version
   npm --version
   ```
   Deberías ver algo como `v20.x.x` y `10.x.x`.

---

## Paso 2 — Instalar MiKTeX (LaTeX para Windows)

MiKTeX es el compilador LaTeX que necesita TeXForge para generar los PDFs.

1. Ve a https://miktex.org/download
2. Descarga el **instalador para Windows** (botón azul "Download")
3. Ejecuta el instalador:
   - Elige **"Install MiKTeX only for me"** (más sencillo)
   - Deja el directorio por defecto
   - En "Settings" → activa **"Install missing packages on-the-fly: Yes"**
   - Completa la instalación
4. **Reinicia el ordenador** para que se actualice el PATH
5. Verifica en PowerShell:
   ```
   pdflatex --version
   ```
   Deberías ver algo como `MiKTeX-pdfTeX...`

### Alternativa: TeX Live (más completo pero más grande ~4GB)
Si prefieres TeX Live: https://tug.org/texlive/windows.html

---

## Paso 3 — Instalar TeXForge

1. Descarga la carpeta `texforge` de este proyecto
2. Abre **PowerShell** en la carpeta `texforge` (clic derecho → "Abrir en Terminal")
3. Instala las dependencias:
   ```
   npm install
   ```
   Espera a que termine (puede tardar 1-2 minutos la primera vez)

---

## Paso 4 — Ejecutar TeXForge

Para usar la app en modo desarrollo:
```
npm start
```

La ventana de TeXForge se abrirá. En la barra lateral verás el estado de los motores LaTeX:
- ✓ verde = instalado y listo
- ✗ rojo = no encontrado (revisa el Paso 2)

---

## Paso 5 (opcional) — Crear instalador .exe

Si quieres tener un instalador de Windows para compartir o instalar en otros PCs:

1. Instala electron-builder globalmente:
   ```
   npm install -g electron-builder
   ```
2. Genera el instalador:
   ```
   npm run build
   ```
3. El archivo `.exe` aparecerá en la carpeta `dist/`

---

## Uso básico de TeXForge

| Acción | Atajo |
|---|---|
| Compilar | `F5` |
| Guardar | `Ctrl+S` |
| Vista dividida | `Ctrl+\` |
| Solo editor | `Ctrl+1` |
| Solo preview | `Ctrl+2` |
| Abrir carpeta | `Ctrl+Shift+O` |
| Nuevo archivo | `Ctrl+N` |

**Clic derecho** sobre cualquier archivo en el explorador para:
- Renombrar
- Asignar color de etiqueta
- Mover a carpeta
- Duplicar
- Eliminar

**Doble clic** en el logo "⚗ TeXForge" para abrir la configuración de colores, fuentes y motor de compilación.

---

## Solución de problemas frecuentes

**"No se encontró pdflatex"**
→ MiKTeX no está en el PATH. Abre MiKTeX Console → Settings → y comprueba que la ruta está en las variables de entorno. Reinicia el ordenador.

**La ventana se abre pero no aparece nada**
→ Ejecuta `npm start` desde PowerShell para ver el error en la consola.

**Error "ENOENT electron"**
→ Ejecuta `npm install` de nuevo en la carpeta texforge.

**El PDF no se actualiza**
→ Asegúrate de que el archivo .tex está guardado antes de compilar (Ctrl+S).
