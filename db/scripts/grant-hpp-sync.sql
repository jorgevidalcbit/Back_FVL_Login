-- Procedimiento manual: dar el permiso de sincronizacion HPP a una instalacion que ya existe.
--
-- Las API Keys nuevas de tipo mobile ya incluyen hpp:sync. Las emitidas antes de este cambio no lo
-- tienen y su PUT /hpp/atenciones/{atencionId} responde 403. Este script se lo agrega a UNA
-- instalacion concreta, identificada por su nombre, y nunca a todas.
--
-- Uso: sustituir @nombre por el nombre con el que se registro la instalacion y ejecutar el script
-- sobre la base de la aplicacion. Es idempotente: no agrega el permiso dos veces.
-- La alternativa sin SQL es registrar la instalacion de nuevo desde la app (POST /installations).

SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

DECLARE @nombre NVARCHAR(128) = N'nombre-de-la-instalacion';

UPDATE dbo.api_key
SET permisos = CONCAT(permisos, N',hpp:sync'),
    fecha_modificacion = SYSUTCDATETIME()
WHERE nombre = @nombre
  AND tipo_cliente = 'mobile'
  AND revocado = 0
  AND CONCAT(N',', permisos, N',') NOT LIKE N'%,hpp:sync,%';

SELECT @@ROWCOUNT AS instalaciones_actualizadas;
