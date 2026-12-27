export class ApiError extends Error {
  constructor(message, code, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export class ApiClient {
  constructor(getSession, updateSession = () => {}, onSessionExpired = () => {}) {
    this.getSession = getSession;
    this.updateSession = updateSession;
    this.onSessionExpired = onSessionExpired;
    this.refreshing = null;
  }

  async request(path, options = {}, retryAfterRefresh = true) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const session = this.getSession();
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
    let response;
    try {
      response = await fetch(path, { ...options, headers });
    } catch (error) {
      if (error instanceof TypeError) {
        throw new Error('Cannot reach the ProjectHub server. Check that the server is running and try again.');
      }
      throw error;
    }

    if (response.status === 401 && retryAfterRefresh && session?.refresh_token && path !== '/api/auth/refresh') {
      if (await this.refreshSession(session.refresh_token)) return this.request(path, options, false);
      this.onSessionExpired();
    }

    const body = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new ApiError(body?.error?.message || 'Request failed', body?.error?.code, response.status);
    return body?.data;
  }

  async refreshSession(refreshToken) {
    if (!this.refreshing) {
      this.refreshing = (async () => {
        let response;
        try {
          response = await fetch('/api/auth/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: refreshToken }),
          });
        } catch (error) {
          if (error instanceof TypeError) {
            throw new Error('Cannot reach the ProjectHub server while refreshing your session.');
          }
          throw error;
        }

        const body = response.status === 204 ? null : await response.json();
        if (!response.ok || !body?.data?.session) {
          this.updateSession(null);
          return false;
        }
        this.updateSession({ ...body.data.session, user: body.data.user });
        return true;
      })().finally(() => {
        this.refreshing = null;
      });
    }
    return this.refreshing;
  }
}
