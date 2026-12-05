import * as httpApi from './httpApi.js';

export { ApiError, isApiError, onUnauthorized } from './apiClient.js';

export async function loadApi(mock) {
  return mock ? import('./mockApi.js') : httpApi;
}
