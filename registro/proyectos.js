/*
  PROYECTOS DEL FORMULARIO /registro/
  ------------------------------------
  Cada anuncio enlaza a su proyecto con ?p=clave, por ejemplo:
    https://tuinversionendubai.com/registro/?p=ardee-views&utm_source=meta&utm_campaign=ardee
  Sin ?p= se abre el proyecto de "porDefecto".

  Para añadir un proyecto: copia el bloque de "ardee-views", cambia la clave y los textos,
  y sube sus imágenes a /assets/img/<carpeta>/. Si un paso no tiene imagen, déjalo en "".
  Con lang: "en" el formulario sale en inglés (o añade &lang=en al enlace).
*/
window.REGISTRO = {
  // ID del Píxel de Meta (solo números). Vacío = sin píxel.
  pixel: "1481867313456577",

  porDefecto: "ardee-views",

  proyectos: {
    "ardee-views": {
      nombre: "Ardee Views",
      promotor: "Ardee Developments",
      zona: "Al Marjan Island · Ras Al Khaimah",
      marca: ["Ardee", "Views"],  // nombre arriba en mayúsculas separado por una barra fina ([] = nombre normal)
      subtitulo: false,           // false = no mostrar zona ni promotor debajo del nombre
      lang: "es",
      prefijo: "+34",            // país que sale marcado en el teléfono
      folleto: "/assets/docs/ardee-views-presentacion.pdf", // PDF que se descarga al final ("" = sin botón)
      imagenes: {
        tipo: "/assets/img/the-views/torres-mar.webp",
        motivo: "/assets/img/the-views/isla-general.webp",
        cuando: "/assets/img/the-views/lobby-recepcion.webp",
        presupuesto: "/assets/img/the-views/salon.webp",
        pagos: "",
        contacto: "",
        whatsapp: "",
        datos: "",
        ciudad: "",
        final: "/assets/img/the-views/torres.webp"
      },
      tipos: ["Estudio", "1 dormitorio", "2 dormitorios"],
      presupuestos: ["Menos de 150.000 EUR", "150.000 – 300.000 EUR", "300.000 – 500.000 EUR", "Más de 500.000 EUR"]
    },

    // Versión para las campañas de México: teléfono +52, presupuestos en USD y "recámaras"
    "ardee-views-mx": {
      nombre: "Ardee Views",
      promotor: "Ardee Developments",
      zona: "Al Marjan Island · Ras Al Khaimah",
      marca: ["Ardee", "Views"],
      subtitulo: false,
      lang: "es",
      prefijo: "+52",
      folleto: "/assets/docs/ardee-views-presentacion.pdf",
      imagenes: {
        tipo: "/assets/img/the-views/torres-mar.webp",
        motivo: "/assets/img/the-views/isla-general.webp",
        cuando: "/assets/img/the-views/lobby-recepcion.webp",
        presupuesto: "/assets/img/the-views/salon.webp",
        pagos: "",
        contacto: "",
        whatsapp: "",
        datos: "",
        ciudad: "",
        final: "/assets/img/the-views/torres.webp"
      },
      tipos: ["Estudio", "1 recámara", "2 recámaras"],
      presupuestos: ["Menos de 250,000 USD", "250,000 – 400,000 USD", "400,000 – 600,000 USD", "Más de 600,000 USD"]
    }

    /* Ejemplo para otro proyecto (quita las barras y el asterisco para activarlo):
    ,"nombre-del-proyecto": {
      nombre: "Nombre del proyecto",
      promotor: "Nombre de la promotora",
      zona: "Zona · Dubái",
      lang: "es",
      prefijo: "+34",
      folleto: "/assets/docs/folleto-del-proyecto.pdf",
      imagenes: { tipo: "/assets/img/proyecto/1.webp", motivo: "/assets/img/proyecto/2.webp", cuando: "", presupuesto: "",
                  pagos: "", contacto: "", whatsapp: "", datos: "", ciudad: "", final: "/assets/img/proyecto/3.webp" },
      tipos: ["Villa", "Townhouse", "Ático"],
      presupuestos: ["2,5M – 5M AED", "5M – 10M AED", "Más de 10M AED"]
    }
    */
  }
};
