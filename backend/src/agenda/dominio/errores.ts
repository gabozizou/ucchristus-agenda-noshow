/** Error de una regla de negocio: la API lo responde como 409/422 con su código. */
export class ReglaNegocioError extends Error {
  constructor(
    public readonly regla: string,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = 'ReglaNegocioError';
  }
}
