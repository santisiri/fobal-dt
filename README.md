# Fóbal DT · El espejo de Caruso

[Entrá al vestuario](https://santisiri.github.io/fobal-dt/)

Atlético Sur juega la final por el ascenso. Antes de la charla, el técnico se mira al espejo de El Galpón. Esta primera demo se queda ahí. **Continuar** abre un aviso y te permite volver al espejo.

## Cómo jugar

- Activá la cámara, mirá de frente y usá **Centrar** para recalibrar. Girá, sonreí o acercate.
- Sin cámara, mové los controles de giro, mentón, boca y sonrisa. **Divertido** reproduce una actuación de ocho segundos y te deja elegir otras emociones.
- **Alejar** muestra el cuerpo. Con la cámara activa, mostrá las manos y tocate el pecho dos veces para repetir la cábala de la medallita.
- Con el teclado, usá C para la cámara, R para centrar, T para la cábala en plano medio sin cámara, F para pantalla completa y Esc para pausar.

## Requisitos y privacidad

Usá un navegador actualizado con WebGL 2 y aceleración gráfica. Recomendamos una computadora con buena conexión para la primera carga. Los datos del personaje, las texturas y el seguimiento ocupan varios cientos de MB. En equipos con poca memoria el navegador puede cerrar la pestaña.

La cámara es opcional y sólo se pide al activarla. El seguimiento se procesa en tu navegador. La demo no pide micrófono ni envía tus imágenes a un servidor. Si calibrás los toques, guarda los umbrales en tu navegador.

## Desarrollo

Con Node.js 22.12 o superior, ejecutá `npm ci` y `npm run dev`. Abrí la URL local que imprime Vite. Para generar y probar la versión estática usá `npm run build` y `npm run preview`. El sitio se publica desde la rama `main` con GitHub Actions. No necesita claves de servicios de IA.

La cabeza combina gaussianas, una secuencia sintética de HappyWan y seguimiento con GNM v4, ONNX Runtime Web y MediaPipe. Three.js dibuja la escena. La prueba opcional `?boca=1` indica cuándo se registra una sonrisa o una apertura sostenida en cada perfil.

## Créditos

Recreación ficticia de Ricardo Caruso Lombardi con imágenes y voces generadas con IA. Las actuaciones y la historia de Atlético Sur son ficticias. El proyecto no está afiliado al entrenador ni cuenta con su aval.

Los avisos de terceros acompañan al sitio en [licencias](public/licencias.txt), [GNM](public/gnm-LICENSE.txt), [GLR y ONNX Runtime](public/glr/), [MediaPipe](public/mediapipe/) y [fflate](public/fflate-LICENSE.txt).
