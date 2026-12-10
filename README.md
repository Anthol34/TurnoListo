# TurnoListo
Planificador de turnos para locales de comida rápida con estudiantes. El encargado ve a quién puede pedir cobertura y la persona invitada decide desde su celular.

## Propuesta para el Builder Day
Desde Nómina se puede revisar la semana completa o filtrar por sección. Para simular una ausencia, abre la vista personal desde Equipo, elige un turno y solicita el permiso. En Coberturas el encargado puede proponer un reemplazo disponible.

## Alcance
Demo individual con una semana de datos ficticios. Cada visitante abre su propio local de prueba. Los enlaces personales permiten ensayar el flujo en distintos teléfonos. Quien tenga el enlace actúa con ese rol. Usar solo con datos de prueba.

## Arquitectura
Vercel sirve HTML, CSS y módulos JavaScript estáticos desde public/. Supabase Postgres conserva el estado y valida los cambios. La API comprueba el enlace de acceso y bloquea la fila del local durante cada operación. Un documento semanal pequeño evita consultas por empleado o por celda. La interfaz solicita un resumen al abrir, al actualizar y después de cada acción. Sin tareas programadas ni suscripciones permanentes.

## Evento
Construido durante la ronda. La entrega requiere URL pública, repositorio público y proyecto Supabase vinculado. Revisar título, descripción e icono antes de enviar: la plataforma captura la vista previa al enviar.
https://supabase.com/builderday/rules


## Escanear un horario universitario
En la vista personal, abre Clases y selecciona una captura de la cuadrícula. El navegador carga el lector OCR cuando lo necesita, lee las cabeceras y las horas, y agrupa los bloques ocupados contiguos. Revisa las franjas y confirma para sustituir el horario en Supabase. El lector espera columnas de días consecutivos en español y filas de duración regular con horas de inicio y fin. Si la lectura falla, el horario anterior se conserva.

## Nómina importada
La demo de diciembre usa 24 nombres y 98 turnos transcritos con autorización para su publicación. El primer bloque se interpretó como Caja. Heladería solo muestra el encabezado en el original. Se simularon cuatro contratos completos a partir de semanas de 40 horas; los demás contratos se pueden revisar desde Equipo. Las diferencias con los objetivos semanales se muestran para revisión.

