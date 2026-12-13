# TurnoListo
Planificador de turnos para locales de comida rápida con estudiantes. El encargado ve a quién puede pedir cobertura y la persona invitada decide desde su celular.

## Funcionalidades principales
- **Nómina semanal**: revisa la semana completa, filtra por sección y exporta la nómina en PNG.
- **Turnos por día**: visualiza en una tabla horaria cómo ocupa cada persona las horas del día seleccionado, asigna o edita turnos y rellena huecos automáticamente.
- **Coberturas**: el encargado propone un reemplazo disponible según sección, horario libre y jornada; la persona invitada acepta o rechaza desde su enlace personal.
- **Equipo y Configuración**: administra empleados, contratos, dotación mínima por sección y reglas de jornada.
- **Ficha del empleado → Clases**: los encargados pueden registrar o escanear el horario universitario para evitar cruces.

## Arquitectura
Vercel sirve HTML, CSS y módulos JavaScript estáticos desde `public/`. Supabase Postgres conserva el estado y valida los cambios. La API comprueba el enlace de acceso y bloquea la fila del local durante cada operación. Un documento semanal pequeño evita consultas por empleado o por celda. La interfaz solicita un resumen al abrir, al actualizar y después de cada acción, sin tareas programadas ni suscripciones permanentes.

## Escanear un horario universitario
Desde Equipo, abre la ficha del empleado, elige Clases y selecciona una captura de la cuadrícula. El navegador carga el lector OCR cuando lo necesita, lee las cabeceras y las horas, y agrupa los bloques ocupados contiguos. Revisa las franjas y confirma para sustituir el horario en Supabase. El lector espera columnas de días consecutivos en español y filas de duración regular con horas de inicio y fin. Si la lectura falla, el horario anterior se conserva.

## Nómina base
La semana inicial incluye 24 personas y 98 turnos distribuidos por sección (Cajeros, Barreros, Cocina, Apoyo, Heladores y Anfitriones), con jornadas de 100% (40 h), 75% (30 h) y 50% (20 h) que se pueden ajustar desde Equipo y Configuración.

## Acceso por usuario y contraseña
El navegador usa Supabase Auth con un identificador interno derivado del nombre de usuario. La interfaz no solicita correo ni envía confirmaciones. Las cuentas se crean desde el modal de cuenta por un administrador. Los encargados gestionan el mismo local y los administradores también crean usuarios, restablecen contraseñas y activan o desactivan accesos.
Las credenciales de servicio permanecen en la Edge Function accounts. Los RPC anteriores quedan sin acceso directo desde el navegador y tl_access valida una cuenta activa en cada petición. La clave pública del cliente no concede acceso a los horarios. Las sesiones se renuevan con Supabase Auth. Tras cambiar su contraseña, el usuario vuelve a iniciar sesión.
La contraseña inicial de Admin se entrega por chat, nunca se publica en el repositorio. Si el navegador conserva la sala anterior, Admin puede recuperarla desde el modal de cuenta para usarla como local compartido.

## Acceso de empleados por PIN
La pantalla de acceso tiene un apartado Empleado con selector de nombre y PIN de seis dígitos. Los empleados no se registran en Supabase Auth. Los 24 empleados importados reciben códigos aleatorios y los empleados nuevos reciben uno al crearlos. Los encargados pueden consultar, regenerar y desactivar cada PIN desde Equipo → Abrir ficha → Acceso.
La validación del PIN ocurre en Postgres con hash bcrypt y límites de intentos por empleado y origen. La sesión de empleado dura doce horas, guarda únicamente el hash del token en la base y queda revocada al cambiar o desactivar el PIN. La copia recuperable del PIN está cifrada en el esquema privado y solo se entrega a cuentas de encargados activas.
El empleado solo consulta sus turnos, sus permisos e invitaciones de cobertura. Puede solicitar permiso para una fecha futura o de hoy, retirarlo mientras esté pendiente y aceptar o rechazar un relevo. No puede gestionar cuentas, empleados, reglas ni turnos ajenos.
Los permisos nuevos se cargan al abrir Coberturas y mediante Actualizar. Si hay turnos que cubrir, la aprobación del encargado abre solicitudes de relevo y el permiso se confirma cuando se cubren. Los días aprobados o en búsqueda de relevo se excluyen de nuevas asignaciones. Los permisos sin turnos se aprueban directamente. La implementación usa Database/RPC para los empleados; los encargados mantienen Supabase Auth.

## Navegación
El sistema tiene cuatro secciones: Nómina, Coberturas, Equipo y Configuración. Nómina integra Semana y Día y conserva la semana y el filtro al alternar. Equipo abre una ficha con Datos, Clases y Acceso, en un modal ancho de escritorio o a pantalla completa en móvil. Los usuarios encargados se gestionan desde Configuración por Admin; la cuenta de la cabecera mantiene contraseña y cierre de sesión.
