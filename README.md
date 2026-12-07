# Microservicio de login - Fundacion Valle del Lili

Microservicio REST en **Express + TypeScript** para el **registro de cuentas**, la **confirmacion de
correo electronico** y el **inicio de sesion** de las aplicaciones de la Fundacion Valle del Lili.
La informacion persiste en **SQL Server**.

El proyecto sigue los _Lineamientos Desarrollo de Software - Aplicaciones Moviles y Web V1.0.7_ de la
Subdireccion de Informatica.

## Documentacion

La fachada interna opcional de Atención al Parto se configura con mTLS y valida la sesión contra su instalación. Consulta la [configuración de integración AP](../aidlc-docs/construction/build-and-test/ap-integracion-backend.md).

| Artefacto                              | Ubicacion                                  |
| -------------------------------------- | ------------------------------------------ |
| Especificacion funcional y técnica     | `odd/tasks/login-microservice.md`          |
| Guia de consumo de la API              | `docs/api-guide.html`                      |
| Consumo desde la app movil             | `docs/flujo-aplicacion-movil.md`           |
| Documentacion interactiva (Swagger UI) | `/api-docs` del servicio en ejecucion      |
| Documento OpenAPI 3.1                  | `/api-docs.json` del servicio en ejecucion |
| Registro de cambios                    | `CHANGELOG.md`                             |
| Esquema de base de datos               | `db/init/`                                 |
| Configuracion de variables de entorno  | `.env.example` (plantilla)                 |

## Requisitos

- **Node.js 24 o superior** para el contenedor y para los scripts de `npm`.
- **Bun 1.4 o superior** para el desarrollo local en la maquina del equipo.
- **SQL Server 2019 o superior** (compatible con Azure SQL).
- **Docker** y **Docker Compose** para el despliegue.

## Desarrollo local

La base de datos no se levanta en Docker: el servicio se conecta a la instancia de SQL Server
desplegada que se indique en el archivo de variables de entorno.

```bash
# Instalar dependencias con Bun (entorno de desarrollo local).
bun install

# Copiar la plantilla de variables de entorno y ajustar los valores.
# La plantilla se versiona; el archivo .env con valores reales nunca se versiona.
cp .env.example .env

# Definir en el archivo .env lo que el compose exige de forma explicita:
# JWT_ACCESS_SECRET, DB_USER y DB_PASSWORD.
# El servidor de base de datos ya viene apuntado a la instancia desplegada en la plantilla.

# Aplicar el esquema. Si la base de datos todavia no existe, el script la crea de forma
# idempotente y despues aplica las tablas. Volver a ejecutarlo no vuelve a crearla.
bun run db:init

# Levantar el servicio. La base de datos es la desplegada, no un contenedor local.
docker compose up -d

# Ejecutar en modo vigilancia.
bun run dev
```

Para trabajar contra una base local en Docker, en lugar de la desplegada:

```bash
docker compose --profile local-db up -d sqlserver
```

y definir `DB_SERVER=sqlserver` en el archivo `.env`.

La confirmacion usa `CONFIRM_CODE_TTL_HOURS` (24 horas por defecto) y
`CONFIRM_CODE_MAX_ATTEMPTS` (5 intentos fallidos por defecto). Sus limites de frecuencia son
`RATE_LIMIT_CONFIRM_PER_IDENTIFIER` (10 intentos por correo) y `RATE_LIMIT_CONFIRM_PER_IP`
(30 por IP), en la ventana de `RATE_LIMIT_WINDOW_MINUTES`. Ya no se usan
`JWT_CONFIRM_SECRET`, `JWT_CONFIRM_TTL` ni `PUBLIC_BASE_URL`. La plantilla `.env.example`
esta pendiente de actualizacion antes del proximo despliegue.

El acceso usa `LOGIN_CODE_TTL_MINUTES` (10 minutos) y `LOGIN_CODE_MAX_ATTEMPTS` (5 intentos). Los limites de solicitud son `RATE_LIMIT_LOGIN_CODE_PER_IDENTIFIER` (5 por correo) y `RATE_LIMIT_LOGIN_CODE_PER_IP` (20 por IP), en la misma ventana.

En los ambientes de calidad y produccion la base de datos la crea el administrador de bases de
datos y el rol de la aplicacion solo necesita permisos de lectura y escritura sobre ella. En ese
caso el script nunca intenta crearla y solo aplica el esquema.

### Conexion sin certificado

La plantilla deja `DB_ENCRYPT=true` y `DB_TRUST_SERVER_CERTIFICATE=true`: el trafico hacia la base
va cifrado, pero no se valida el certificado del servidor porque no se entrega la cadena de la
AWS RDS CA. Para validar el certificado, hay que instalar esa cadena en la imagen y dejar
`DB_TRUST_SERVER_CERTIFICATE=false`.

## Esquema de base de datos

Todo el DDL vive en archivos `.sql`. El script `bun run db:init` no contiene sentencias de
creacion: solo lee esos archivos y los envia al servidor.

| Archivo                                | Que define                                                                                                                                           | Donde se aplica                 |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `db/init/00-create-database.sql`       | Crea la base de datos si no existe. Sustituye la variable `$(DB_NAME)` por el valor de `DB_DATABASE`.                                                | Contra `master`                 |
| `db/init/01-schema.sql`                | Las tablas `usuario`, `log_session` y `api_key` con sus indices y restricciones.                                                                     | Contra la base de la aplicacion |
| `db/init/02-codigo-confirmacion.sql`   | Crea la tabla `dbo.codigo_confirmacion`.                                                                                                             | Contra la base de la aplicacion |
| `db/init/02-catalogos-geograficos.sql` | Las tablas `catalogo_departamento` (33) y `catalogo_municipio` (1.120) con los codigos DANE como `VARCHAR`.                                          | Contra la base de la aplicacion |
| `db/init/03-catalogo-rol.sql`          | La tabla `catalogo_rol` (codigo numerico, nombre y area de servicio).                                                                                | Contra la base de la aplicacion |
| `db/init/06-codigo-login.sql`          | Crea la tabla `dbo.codigo_login`.                                                                                                                    | Contra la base de la aplicacion |
| `db/init/05-usuario-sin-password.sql`  | Elimina la columna `pass_hash` de `usuario`.                                                                                                         | Contra la base de la aplicacion |
| `db/init/04-usuario-catalogos.sql`     | Agrega a `usuario` las columnas `codigo_departamento`, `codigo_municipio` y `codigo_rol` (`NOT NULL`, con FK a los catalogos). Exige la tabla vacia. | Contra la base de la aplicacion |
| `db/scripts/unlock-user.sql`           | Procedimiento manual para desbloquear una cuenta desactivada.                                                                                        | Contra la base de la aplicacion |

Antes de desplegar el servicio se deben aplicar `db/init/02-codigo-confirmacion.sql` y `db/init/06-codigo-login.sql` por separado con `sqlcmd`, porque la base de datos desplegada es compartida con otra aplicacion.

Los scripts de `db/init/` son idempotentes: pueden ejecutarse varias veces sin duplicar objetos. Cada bloque separado por `GO` se envia como un lote independiente,
por lo que tambien se pueden aplicar a mano con `sqlcmd`, sin depender de Node:

```bash
# Contra la base local en Docker (perfil local-db).
docker cp db/init/01-schema.sql login-sqlserver-1:/tmp/01-schema.sql
docker exec -it login-sqlserver-1 /opt/mssql-tools18/bin/sqlcmd   -S localhost -U sa -P '<senia>' -C -d FVL_Login -i /tmp/01-schema.sql

# Contra la instancia desplegada, desde cualquier equipo con las herramientas de sqlcmd.
sqlcmd -S hpp-dev-sql.cul4syiguuqq.us-east-1.rds.amazonaws.com -U '<usuario>' -P '<senia>'   -C -d FVL_Login -i db/init/01-schema.sql
```

## Confirmacion de correo

Al completar el registro y aceptar los terminos y condiciones, la cuenta queda en estado `C`
y se envia por correo un codigo de 6 digitos. Se almacena como hash argon2id en
`dbo.codigo_confirmacion`, nunca en texto plano. La persona lo digita en la aplicacion, que
envia la solicitud siguiente con una API Key que tenga el permiso `auth:confirm-email`:

```bash
curl -X POST 'http://localhost:3000/backend/dev/v1/auth/confirm-email' \
  -H 'Content-Type: application/json' \
  -H 'X-API-Key: REEMPLAZAR_CON_API_KEY' \
  -d '{"email":"usuario@ejemplo.com","codigo":"123456"}'
```

Sustituya la API Key y, si corresponde, la direccion del servicio. El codigo va en el cuerpo,
nunca en la URL. La cuenta pasa a `A` y la respuesta es 200 con `Correo confirmado.`.
El antiguo GET por enlace ya no existe.

El codigo vence en 24 horas por defecto; el quinto intento fallido lo invalida y responde 429.
El endpoint devuelve `USUARIO_NO_ENCONTRADO` (404), `CUENTA_YA_CONFIRMADA` (409),
`CODIGO_CONFIRMACION_NO_EXISTE` (404), `CODIGO_CONFIRMACION_VENCIDO` (400),
`CODIGO_CONFIRMACION_INVALIDO` (400) o `CODIGO_CONFIRMACION_INVALIDADO` (429).

## Verificacion

```bash
bun run typecheck   # TypeScript estricto
bun run lint        # ESLint
bun run format:check # Prettier
bun run test:coverage # Vitest con cobertura minima de 80 %
```

## Convenciones

- Rutas bajo el prefijo `/backend/{ambiente}/v{version}/`, con ambientes `dev`, `qas` y `prd`.
- Respuesta estandar: `{ message, error, code, data }`.
- TypeScript estricto sin `any`; en la frontera de entrada se usa `unknown` y se reduce por validacion.
- Programacion funcional; sin estado mutable compartido.
- Todo archivo abre con un bloque JSDoc con descripcion en ingles, `@author` y `@version`.

## Documentacion interactiva

El servicio publica la documentacion de consumo en dos formatos:

- **`/api-docs`**: interfaz interactiva (Swagger UI) con ejecucion de peticiones desde el navegador.
- **`/api-docs.json`**: documento OpenAPI 3.1, para importarlo en Postman, Insomnia o en la
  generacion automatica de clientes.

Los cuerpos de las peticiones que muestra la documentacion se derivan de los mismos validadores
`zod` que validan el trafico en tiempo de ejecucion, de modo que la documentacion no puede
desincronizarse de lo que el servicio realmente acepta.

Los recursos de la interfaz se sirven desde la instalacion local de `swagger-ui-dist`, nunca desde
un CDN de terceros. La interfaz tiene su propia politica de seguridad de contenido, que permite sus
scripts y estilos y mantiene la prohibicion de ser embebida en marcos; el resto de la API sigue con
la politica estricta que solo admite JSON. Si la politica institucional exige que la documentacion
no sea alcanzable desde la red, se puede restringir la ruta en el `nginx` de referencia.

## Estado y pendientes

Consulte la seccion _Pendientes_ de `CHANGELOG.md` para las funcionalidades identificadas en los
lineamientos y que aun no hacen parte de esta version.
