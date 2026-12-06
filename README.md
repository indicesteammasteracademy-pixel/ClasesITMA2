# ClasesITMA2 · Plataforma de clases de ITMA Academy

Página de clases para alumnos registrados: videos y PDF guardados en Google Drive, progreso por módulo, preguntas por clase y panel del profesor.

- **Front:** `index.html`, `app.js` y `styles.css`, publicados en GitHub Pages.
- **Backend:** Google Apps Script (`Codigo.gs`), publicado como aplicación web.

## Cómo funciona el acceso

- El profesor registra a cada alumno con su correo. Al alumno le llega una **contraseña temporal** y en su primer ingreso tiene que crear una propia: mínimo 12 caracteres, con mayúscula, minúscula, número y símbolo.
- Las contraseñas se guardan **cifradas** (hash con sal). Nadie puede verlas. Si un alumno la olvida, el profesor usa **Restablecer clave**.
- Al entrar, el servidor entrega un **token de sesión** firmado: 14 días para alumnos y 12 horas para el profesor. El navegador guarda solo ese token, nunca la contraseña.
- El token deja de servir si la persona cambia su contraseña, si se le restablece, si se borra el alumno o si cambia `ADMIN_PASSWORD`.
- Las clases bloqueadas llegan al alumno sin el ID del video.

## Entrar como profesor

Abre la página con `#admin` al final de la URL (por ejemplo `.../ClasesITMA2/#admin`) y toca **Soy profesor**.
Un alumno con rol de administrador entra con su correo y su contraseña, y cambia entre su vista y el panel con el botón **Panel de admin**.

## Configurar el backend

1. En Apps Script, pega `Codigo.gs`.
2. Ve a ⚙️ **Configuración del proyecto → Propiedades del script** y agrega `ADMIN_PASSWORD` con una clave de mínimo 12 caracteres. No la escribas dentro del código.
3. Ejecuta `verificarConfig()` y revisa el registro. Ejecuta `autorizarCorreo()` si es la primera vez.
4. Ve a **Implementar → Administrar implementaciones → ✏️ → Nueva versión → Implementar**. La URL `/exec` sigue siendo la misma.
5. Si la URL cambia, actualiza la constante `API` al inicio de `app.js`.

## Datos guardados (Propiedades del script)

| Clave | Contenido |
|---|---|
| `a:correo` | hash de la contraseña |
| `pwchange:correo` | `1` si debe cambiar su contraseña temporal |
| `n:correo` | nombre y apellido |
| `r:correo` | `admin` si tiene rol de administrador |
| `v:correo` | IDs de las clases vistas |
| `u:correo` | última visita y número de visitas |
| `foto:correo` | ID del archivo privado con su foto |
| `ADMIN_PASSWORD` | clave del profesor principal |
| `SECRETO_TOKEN` | se crea solo; firma las sesiones (no lo compartas) |
| `preguntasId` | ID del archivo `itma_preguntas.json` |

> Las Propiedades del script tienen un límite total de 500 KB. Si la academia pasa de unos 60–80 alumnos activos, conviene mover alumnos y progreso a una hoja de Google Sheets.
