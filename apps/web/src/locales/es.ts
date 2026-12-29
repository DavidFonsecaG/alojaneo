// Not shown yet (see lib/i18n.ts). Defines the keys every language must have.
// **Text** is shown in bold and names a control exactly as the screen shows it
// (the screens themselves are in English).
export const es = {
  "onboarding.title": "Primeros pasos",
  "onboarding.open": "Abrir Primeros pasos",
  "onboarding.openPending": "Abrir Primeros pasos, pendientes: {count}",
  "onboarding.close": "Cerrar",
  "onboarding.introTitle": "Configura tu hotel",
  "onboarding.introBody": "Sigue estos pasos para empezar a recibir reservas.",
  "onboarding.progress": "{done} de {total} completados",
  "onboarding.minutesLeft": "Unos {minutes} min",
  "onboarding.loading": "Cargando tus pasos…",
  "onboarding.loadError": "No pudimos cargar tus pasos.",
  "onboarding.staleError": "No pudimos actualizar tu progreso.",
  "onboarding.saveError": "No pudimos guardar el cambio. Inténtalo de nuevo.",
  "onboarding.retry": "Reintentar",
  "onboarding.optional": "Opcional",
  "onboarding.done": "Completado",
  "onboarding.skipped": "Omitido",
  "onboarding.skip": "Omitir",
  "onboarding.unskip": "Volver a incluir",
  "onboarding.help": "¿Necesitas ayuda?",
  "onboarding.hide": "Ocultar lista",
  "onboarding.hideConfirm":
    "Se ocultará para todo tu hotel. Puedes volver a abrirla desde el menú de tu cuenta.",
  "onboarding.hideYes": "Ocultar",
  "onboarding.cancel": "Cancelar",
  "onboarding.successTitle": "¡Listo!",
  "onboarding.successHotel": "Tu hotel está configurado. Comparte tu enlace para recibir reservas.",
  "onboarding.successYou": "Completaste todos tus pasos.",
  "onboarding.successLink": "Tu página de reservas",
  "onboarding.copy": "Copiar enlace",
  "onboarding.copied": "Copiado",
  "onboarding.copyError": "No se pudo copiar",
  "onboarding.openLink": "Abrir",
  "onboarding.finish": "Terminar",

  "onboarding.steps.booking_page.title": "Personaliza tu página de reservas",
  "onboarding.steps.booking_page.body":
    "Agrega una foto de portada para que los huéspedes reconozcan tu hotel.",
  "onboarding.steps.booking_page.do1": "Revisa el nombre en **Hotel name**.",
  "onboarding.steps.booking_page.do2":
    "Haz clic en **Upload photo** y elige una foto ancha.",
  "onboarding.steps.booking_page.do3": "Guarda con **Save changes**.",
  "onboarding.steps.booking_page.cta": "Subir una foto",
  "onboarding.steps.booking_page.hint":
    "Elige una foto ancha de tu hotel y guarda los cambios.",

  "onboarding.steps.room_types.title": "Crea tus tipos de habitación",
  "onboarding.steps.room_types.body":
    "Son las categorías que ofreces, por ejemplo “Doble estándar” o “Suite”.",
  "onboarding.steps.room_types.do1": "Haz clic en **Add room type**.",
  "onboarding.steps.room_types.do2":
    "Escribe el nombre y, en **Sleeps**, cuántas personas caben.",
  "onboarding.steps.room_types.do3":
    "Guarda. Repite con cada tipo que tengas.",
  "onboarding.steps.room_types.cta": "Crear un tipo",
  "onboarding.steps.room_types.hint": "Empieza aquí con tu primer tipo.",

  "onboarding.steps.rooms.title": "Agrega tus habitaciones",
  "onboarding.steps.rooms.body":
    "Son las habitaciones reales de tu hotel, cada una con su número.",
  "onboarding.steps.rooms.do1":
    "Busca el tipo de habitación y haz clic en **Add room**.",
  "onboarding.steps.rooms.do2": "Escribe el número en **Room number**.",
  "onboarding.steps.rooms.do3": "Guarda. Repite con cada habitación.",
  "onboarding.steps.rooms.cta": "Agregar habitaciones",
  "onboarding.steps.rooms.hint":
    "Agrega aquí las habitaciones de este tipo.",

  "onboarding.steps.rates.title": "Configura tus tarifas",
  "onboarding.steps.rates.body":
    "Cada tipo de habitación necesita un precio por noche para poder reservarse.",
  "onboarding.steps.rates.do1": "Haz clic en **Add rate**.",
  "onboarding.steps.rates.do2":
    "Elige el tipo en **Room type** y escribe el precio en **Price per night**.",
  "onboarding.steps.rates.do3":
    "Guarda. Repite hasta que todos los tipos tengan precio.",
  "onboarding.steps.rates.cta": "Agregar una tarifa",
  "onboarding.steps.rates.hint":
    "Crea una tarifa para cada tipo de habitación.",

  "onboarding.steps.team.title": "Agrega a tu equipo",
  "onboarding.steps.team.body":
    "Da a cada persona su propio acceso, con permiso solo para lo que necesita.",
  "onboarding.steps.team.do1": "Haz clic en **Add person**.",
  "onboarding.steps.team.do2":
    "Escribe su correo y una primera contraseña.",
  "onboarding.steps.team.do3":
    "Elige qué puede hacer, guarda y comparte la contraseña con esa persona.",
  "onboarding.steps.team.cta": "Agregar a alguien",
  "onboarding.steps.team.hint": "Crea aquí el acceso de otra persona.",

  "onboarding.steps.test_reservation.title": "Crea una reserva de prueba",
  "onboarding.steps.test_reservation.body":
    "Comprueba que todo funciona antes de recibir a tu primer huésped.",
  "onboarding.steps.test_reservation.do1":
    "En **Guest**, haz clic en **New** y escribe un nombre de prueba.",
  "onboarding.steps.test_reservation.do2":
    "Elige las fechas y una habitación.",
  "onboarding.steps.test_reservation.do3":
    "Haz clic en **Create reservation**. Después puedes cancelarla.",
  "onboarding.steps.test_reservation.cta": "Crear una reserva",
  "onboarding.steps.test_reservation.hint":
    "Haz clic en New para escribir un huésped de prueba.",
} as const;

export type MessageKey = keyof typeof es;
export type Messages = Record<MessageKey, string>;
