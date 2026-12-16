export function notFoundHandler(request, response, next) {
  const error = new Error('Not found')
  error.status = 404

  next(error)
}
