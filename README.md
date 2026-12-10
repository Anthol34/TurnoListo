# TurnoListo
Planificador de turnos para locales de comida rápida con estudiantes. El encargado ve a quién puede pedir cobertura y la persona invitada decide desde su celular.

## Propuesta para el Builder Day
Un viernes, Sofía necesita permiso para su turno en caja. El encargado ve qué compañeros conocen la sección, tienen esas horas libres y pueden sumar el turno según su contrato. Envía la oferta a uno. Si la rechaza, puede elegir a otro. Si acepta, el cambio queda registrado.

## Alcance
Demo individual con una semana de datos ficticios. Cada visitante abre su propio local de prueba. Los enlaces personales permiten ensayar el flujo en distintos teléfonos. Quien tenga el enlace actúa con ese rol. Usar solo con datos de prueba.

## Arquitectura
Vercel sirve HTML, CSS y módulos JavaScript estáticos desde public/. Supabase Postgres conserva el estado y valida los cambios. La API comprueba el enlace de acceso y bloquea la fila del local durante cada operación. Un documento semanal pequeño evita consultas por empleado o por celda. La interfaz solicita un resumen al abrir, al actualizar y después de cada acción. Sin tareas programadas ni suscripciones permanentes.

## Evento
Construido durante la ronda. La entrega requiere URL pública, repositorio público y proyecto Supabase vinculado. Revisar título, descripción e icono antes de enviar: la plataforma captura la vista previa al enviar.
https://supabase.com/builderday/rules


## Escanear un horario universitario
En la vista personal, abre Clases y selecciona una captura de la cuadrícula. El navegador carga el lector OCR cuando lo necesita, lee las cabeceras y las horas, y agrupa los bloques ocupados contiguos. Revisa las franjas y confirma para sustituir el horario en Supabase. El lector espera columnas de días consecutivos en español y filas de duración regular con horas de inicio y fin. Si la lectura falla, el horario anterior se conserva.
