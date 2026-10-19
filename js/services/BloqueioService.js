// ================================
// BLOQUEIO SERVICE - Camada de Domínio
// ================================
// Responsabilidade: lógica de negócio de bloqueios
// Regras: validações, filtros por tenant (empresa_id), composição de dados
//
// 🔧 Herda de BaseService, aceita DataCore via DI
// 🔐 Multi-tenant: mesmo padrão de AgendamentoService/ClienteService

(function() {
// 🔒 VALIDAÇÃO DE DEPENDÊNCIAS CRÍTICAS
if (!window.BaseService) {
  throw new Error('[BOOTSTRAP FATAL] BloqueioService: window.BaseService missing. Ensure BaseService.js loads first.');
}

window.BloqueioService = class BloqueioService extends window.BaseService {
  constructor(core) {
    super(core, 'bloqueios');
  }

  /**
   * 🔍 Obter empresa_id do usuário logado
   * Retorna null para admin (não filtra) ou empresa_id para adm_empresa/profissional
   */
  _getCurrentUserEmpresaId() {
    try {
      const state = window.authFSM?.getState?.();
      const user = state?.session?.user;

      if (!user) {
        console.warn('[BloqueioService] _getCurrentUserEmpresaId: No user found');
        return null;
      }

      // Admin não filtra por empresa
      const role = user.app_metadata?.role || user.user_metadata?.role;
      if (role === 'admin') {
        return null;
      }

      // Para adm_empresa/profissional, retornar empresa_id
      const empresaId = user.app_metadata?.empresa_id || user.user_metadata?.empresa_id;
      return empresaId || null;
    } catch (e) {
      console.error('[BloqueioService] _getCurrentUserEmpresaId error:', e);
      return null;
    }
  }

  /**
   * 🔍 OVERRIDE: Criar bloqueio com empresa_id do usuário logado
   * Admin (sem empresa): herda empresa_id do profissional selecionado.
   * Sem profissional e sem empresa -> erro claro antes do NOT NULL do banco.
   */
  async create(data) {
    this._assertCanAccessApp();

    // Adicionar empresa_id do usuário logado
    const empresaId = this._getCurrentUserEmpresaId();
    if (empresaId) {
      data.empresa_id = empresaId;
    }

    // Admin sem empresa: herdar do profissional selecionado
    if (!data.empresa_id && data.profissional_id) {
      const profissionais = await this.core.query('profissionais', {
        eq: { id: data.profissional_id },
        limit: 1
      });
      const prof = profissionais[0];
      if (prof?.empresa_id) {
        data.empresa_id = prof.empresa_id;
        console.log('[BloqueioService] create() - empresa herdada do profissional:', data.empresa_id);
      }
    }

    if (!data.empresa_id) {
      throw new Error('Selecione um profissional para definir a empresa do bloqueio');
    }

    this._validate(data);
    const result = await this.core.insert(this.table, data);
    this.core.invalidate(this.table);
    return result;
  }

  /**
   * 🔍 OVERRIDE: Listar bloqueios com filtro por empresa_id
   */
  async list(options = {}) {
    this._assertCanAccessApp();

    // Adicionar filtro por empresa_id do usuário logado
    const empresaId = this._getCurrentUserEmpresaId();
    if (empresaId) {
      options.eq = options.eq || {};
      options.eq.empresa_id = empresaId;
      console.log('[BloqueioService] list() - filtering by empresa_id:', empresaId);
    }

    return this.core.query(this.table, options);
  }

  // ================================
  // DOMAIN VALIDATION
  // ================================

  _validate(payload, isUpdate = false) {
    const errors = [];

    if (!isUpdate || payload.titulo !== undefined) {
      if (!payload.titulo) errors.push('titulo é obrigatório');
    }

    if (!isUpdate || payload.inicio !== undefined) {
      if (!payload.inicio) errors.push('inicio é obrigatório');
    }

    if (!isUpdate || payload.fim !== undefined) {
      if (!payload.fim) errors.push('fim é obrigatório');
    }

    // Validar empresa_id para não-admin
    if (!isUpdate || payload.empresa_id !== undefined) {
      const empresaId = this._getCurrentUserEmpresaId();
      if (empresaId && !payload.empresa_id) {
        errors.push('empresa_id é obrigatório para usuários não-admin');
      }
    }

    if (errors.length > 0) {
      throw new Error(`Validação falhou: ${errors.join(', ')}`);
    }
  }
}
})();
