'use strict'

function quoteEmail(number, body) {
  if (!/^\d{1,12}$/.test(number)) throw Error('Invalid folio')
  const text = body.replace(/\r\n?/g, '\n').replaceAll('&','&amp;').replaceAll('<','&lt;')
    .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;').replaceAll('\n','<br>')
  const table = 'role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%"'
  const font = 'font-family:Arial,Helvetica,sans-serif;'
  const link = 'text-decoration:none;color:#32343a;'
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f4f4f5">
<table ${table} bgcolor="#f4f4f5"><tr><td align="center" style="padding:20px 0">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table ${table} bgcolor="#ffffff" style="max-width:600px;table-layout:fixed;background-color:#ffffff">
<tr><td style="padding:28px 7% 24px">
<table ${table}><tr><td width="122"><img src="https://www.bspublicidad.cl/assets/birth-correo.png" width="122" height="64" alt="Birth Studio Publicidad" style="display:block;border:0;${font}font-size:14px;color:#19191c"></td>
<td align="right" style="${font}font-size:10px;line-height:16px;font-weight:bold;color:#76777d;letter-spacing:1.6px">COTIZACIÓN<br><span style="font-size:18px;letter-spacing:0;line-height:26px;color:#19191c">#${number}</span></td></tr></table>
</td></tr>
<tr><td style="padding:0 7%">
<table ${table}><tr><td width="46" height="3" bgcolor="#d21b2b" style="font-size:1px;line-height:3px">&nbsp;</td><td bgcolor="#ededee" style="font-size:1px;line-height:3px">&nbsp;</td></tr></table>
</td></tr>
<tr><td style="${font}font-size:16px;color:#282a2e;line-height:25px;padding:26px 7% 22px;overflow-wrap:anywhere;word-break:break-word">${text}</td></tr>
<tr><td style="padding:0 7% 26px">
<table ${table} bgcolor="#f6f6f7" style="border-radius:8px"><tr>
<td width="46" style="${font}padding:14px 0 14px 14px;color:#bf1223;font-size:12px;font-weight:bold">PDF</td>
<td style="${font}border-left:2px solid white;padding:12px 14px;color:#282a2e;font-size:14px;line-height:21px;overflow-wrap:anywhere"><strong>Cotizacion_${number}.pdf</strong><br><span style="font-size:12px;color:#60636b">Archivo adjunto</span></td>
</tr></table></td></tr>
<tr><td style="${font}padding:0 7% 24px;line-height:23px;font-size:14px;color:#41434a">
<strong style="color:#17171a;font-size:17px">Jhosbel Villarreal</strong><span style="color:#bc1626"> &nbsp;·&nbsp; CEO</span><br>
Birth Studio Publicidad<br>
<a href="https://wa.me/56977247545" style="${link}"><strong>WhatsApp</strong> +56 9 7724 7545</a><br>
<a href="mailto:ventas@bspublicidad.cl" style="${link}">ventas@bspublicidad.cl</a><br>
<a href="https://www.bspublicidad.cl/" style="text-decoration:none;color:#b61424;font-weight:bold">www.bspublicidad.cl</a>
</td></tr>
<tr><td style="${font}padding:18px 7% 22px;border-top:1px solid #ebebed;color:#61636a;font-size:12px;line-height:19px">
<strong>Sociedad de Servicios Birth Studio SpA</strong> &nbsp; <span style="white-space:nowrap">RUT 78.534.949-0</span><br>
Av. Puertas Negras, Praderas de San Miguel 4383,&nbsp;Talca
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`
}
module.exports = {quoteEmail}
