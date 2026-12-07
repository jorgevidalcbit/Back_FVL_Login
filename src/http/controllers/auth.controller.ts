/**
 * Adapt authentication service operations to HTTP requests and responses.
 *
 * @author Andrés Mora <nelsonmora@periferia-it.com>
 * @version 1.0.0
 */
import type { Request, RequestHandler } from 'express';
import type { AuthService, ResultadoSesion } from '../../domain/auth-service.js';
import { AppError } from '../../shared/errors.js';
import { responderOk } from '../http-response.js';
import {
  confirmacionSchema,
  loginSchema,
  loginCodigoSchema,
  refreshSchema,
  registroSchema,
} from '../validators/auth.validators.js';

const sesion = (req: Request): NonNullable<Request['sesion']> => {
  if (!req.sesion) throw new AppError('TOKEN_REQUERIDO', 'Se requiere un token de acceso.', 401);
  return req.sesion;
};
const datosSesion = (resultado: ResultadoSesion): object => ({
  token_acceso: resultado.tokenAcceso,
  token_refresh: resultado.tokenRefresh,
  token_type: 'Bearer',
  expires_in: resultado.expiresIn,
  refresh_expires_at: resultado.refreshExpiresAt,
  usuario: resultado.usuario,
});

export const crearAuthController = (service: AuthService): Record<string, RequestHandler> => ({
  registro: async (req, res) => {
    const body: unknown = req.body;
    const datos = registroSchema.parse(body);
    const resultado = await service.registrar({
      email: datos.email,
      tyc: datos.tyc,
      codigoDepartamento: datos.codigo_departamento,
      codigoMunicipio: datos.codigo_municipio,
      codigoRol: datos.codigo_rol,
    });
    responderOk(
      res,
      'Registro realizado.',
      {
        usuario: resultado.usuario,
        correo_confirmacion_enviado: resultado.correoConfirmacionEnviado,
      },
      201,
    );
  },
  login: async (req, res) => {
    const body: unknown = req.body;
    await service.solicitarCodigoAcceso(loginSchema.parse(body));
    responderOk(
      res,
      'Si la cuenta esta registrada y activa, te enviamos un codigo de acceso a tu correo electronico.',
      { correo_enviado: true },
    );
  },
  loginCodigo: async (req, res) => {
    const body: unknown = req.body;
    responderOk(
      res,
      'Sesion iniciada.',
      datosSesion(await service.iniciarSesionConCodigo({
        ...loginCodigoSchema.parse(body),
        ...(req.apiKey ? { installationId: req.apiKey.uuid } : {}),
      })),
    );
  },
  confirmar: async (req, res) => {
    const body: unknown = req.body;
    const datos = confirmacionSchema.parse(body);
    responderOk(res, 'Correo confirmado.', { usuario: await service.confirmarCodigo(datos) });
  },
  refresh: async (req, res) => {
    const body: unknown = req.body;
    const { refresh_token } = refreshSchema.parse(body);
    responderOk(res, 'Sesion renovada.', datosSesion(await service.renovarSesion(refresh_token)));
  },
  logout: async (req, res) => {
    await service.cerrarSesion(sesion(req).sessionId);
    res.setHeader('Clear-Site-Data', '"cache","cookies","storage"');
    responderOk(res, 'Sesion cerrada.', { mensaje: 'Sesion cerrada' });
  },
  perfil: async (req, res) =>
    responderOk(res, 'Perfil consultado.', {
      usuario: await service.consultarPerfil(sesion(req).uuidUsuario),
    }),
});
