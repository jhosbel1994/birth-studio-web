# Identidad pública de Birth

`public-business.json` registra los datos de identidad y fechas propuestos para confirmar antes del despliegue. No contiene credenciales ni variables privadas. El HTML público mantiene los datos en el documento, sin depender de JavaScript, para buscadores y visitantes sin scripts.

Si cambia un valor, actualiza el JSON, las apariciones correspondientes en las páginas públicas, el formulario, `llms.txt` y las plantillas del sistema si corresponde. Ejecuta `node --test tests/public-site.test.cjs` para detectar inconsistencias antes de publicar.

La razón social y el RUT actuales coinciden con los valores de las plantillas internas `sistema/src/utils/pdf.js` y `sistema/src/utils/email.js`. Confirmar con documentación tributaria vigente. El saludo de Navidad se programa con los atributos `data-month`, `data-start-day`, `data-end-day` y `data-timezone` en `index.html`; ambos días son inclusivos.
