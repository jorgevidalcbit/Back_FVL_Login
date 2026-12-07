/**
 * Contracts required by the application layer from the infrastructure.
 *
 * Repositories are declared as interfaces so the domain does not depend on SQL Server and
 * can be tested with in-memory doubles.
 *
 * @author Andrés Mora <nelsonmora@periferia-it.com>
 * @version 1.0.0
 */
import type {
  ApiKey,
  CodigoAcceso,
  CodigoConfirmacion,
  Departamento,
  EstadoUsuario,
  LogSession,
  Municipio,
  Permiso,
  Rol,
  TipoCliente,
  Usuario,
} from './entities.js';

/** Acceso a los codigos de confirmacion. */
export interface CodigoConfirmacionRepository {
  guardar(codigo: CodigoConfirmacion): Promise<void>;
  buscarNoConsumidoPorUsuario(uuidUsuario: string): Promise<CodigoConfirmacion | null>;
  buscarUltimoPorUsuario(uuidUsuario: string): Promise<CodigoConfirmacion | null>;
  registrarIntentoFallido(
    uuid: string,
    maxIntentos: number,
  ): Promise<{ intentos: number; invalidado: boolean } | null>;
  marcarUsado(uuid: string): Promise<void>;
  invalidar(uuid: string): Promise<void>;
}

/** Acceso a los codigos de inicio de sesion. */
export interface CodigoLoginRepository {
  guardar(codigo: CodigoAcceso): Promise<void>;
  buscarNoConsumidoPorUsuario(uuidUsuario: string): Promise<CodigoAcceso | null>;
  buscarUltimoPorUsuario(uuidUsuario: string): Promise<CodigoAcceso | null>;
  registrarIntentoFallido(
    uuid: string,
    maxIntentos: number,
  ): Promise<{ intentos: number; invalidado: boolean } | null>;
  marcarUsado(uuid: string): Promise<boolean>;
  invalidar(uuid: string): Promise<void>;
}

/** Acceso a las cuentas de usuario. */
export interface UsuarioRepository {
  findByEmail(email: string): Promise<Usuario | null>;
  findByUuid(uuid: string): Promise<Usuario | null>;
  create(nuevoUsuario: NuevoUsuario): Promise<Usuario>;
  updateEstado(uuid: string, estado: EstadoUsuario): Promise<void>;
  activarConCodigoVigente(uuidUsuario: string, uuidCodigo: string): Promise<boolean>;
}

/** Datos minimos para persistir una cuenta nueva. */
export interface NuevoUsuario {
  uuid: string;
  email: string;
  estado: EstadoUsuario;
  tyc: boolean;
  codigoDepartamento: string;
  codigoMunicipio: string;
  codigoRol: number;
}

/** Acceso a los intentos de inicio de sesion y a las sesiones vivas. */
export interface LogSessionRepository {
  registrarIntentoFallido(uuidUsuario: string): Promise<void>;
  registrarSesion(
    uuidUsuario: string,
    refreshTokenHash: string,
    refreshExpiresAt: Date,
    installationId?: string,
  ): Promise<LogSession>;
  rotarRefresh(uuid: string, refreshTokenHash: string, refreshExpiresAt: Date): Promise<void>;
  revocarSesion(uuid: string): Promise<void>;
  contarIntentosFallidosDesdeUltimoExito(uuidUsuario: string): Promise<number>;
  buscarSesionPorHash(refreshTokenHash: string): Promise<LogSession | null>;
}

/** Datos minimos para registrar una credencial de cliente. */
export interface NuevaApiKey {
  uuid: string;
  keyHash: string;
  nombre: string;
  tipoCliente: TipoCliente;
  permisos: Permiso[];
}

/** Acceso a las credenciales de cliente. */
export interface ApiKeyRepository {
  findByHash(keyHash: string): Promise<ApiKey | null>;
  create(nuevaApiKey: NuevaApiKey): Promise<ApiKey>;
  registrarUso(uuid: string): Promise<void>;
}

/** Acceso de solo lectura a los catalogos (geograficos y de roles). */
export interface CatalogoRepository {
  listarRoles(): Promise<Rol[]>;
  listarDepartamentos(): Promise<Departamento[]>;
  listarMunicipios(codigoDepartamento?: string): Promise<Municipio[]>;
}

/** Mensaje de correo saliente. */
export interface MensajeCorreo {
  destinatario: string;
  asunto: string;
  texto: string;
  html: string;
}

/** Servicio de envio de correo. */
export interface MailSender {
  enviar(mensaje: MensajeCorreo): Promise<void>;
}
