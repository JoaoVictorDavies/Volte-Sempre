import { ExternalLink, Mail, MessageCircle, ShieldCheck, Smartphone } from 'lucide-react'

const VOLTE_WHATSAPP_SUPORTE_SITE =
  'https://wa.me/5541995826663?text=Ol%C3%A1%20Volte!%20Preciso%20de%20ajuda%20para%20finalizar%20a%20ativa%C3%A7%C3%A3o%20da%20minha%20conta%20Asaas%20do%20Site%20Pr%C3%B3prio.'
const VOLTE_WHATSAPP_SUPORTE_LINK =
  'https://wa.me/5541995826663?text=Ol%C3%A1%20Volte!%20Preciso%20de%20ajuda%20para%20finalizar%20a%20ativa%C3%A7%C3%A3o%20da%20minha%20conta%20Asaas%20para%20Cobran%C3%A7a%20por%20Link.'

export default function AsaasPosCriacaoCard({ statusAprovacao = 'em_analise', contexto = 'site' }) {
  const isApproved = statusAprovacao === 'aprovada'
  const isLinkContext = contexto === 'cobranca_link'
  const whatsappSuporte = isLinkContext ? VOLTE_WHATSAPP_SUPORTE_LINK : VOLTE_WHATSAPP_SUPORTE_SITE

  return (
    <div className="rounded-3xl border border-[#F4D03F] bg-[#FFFDF2] p-5 sm:p-6 shadow-2xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#1D1D1F] text-[#FFD60A] flex items-center justify-center shrink-0">
            <ShieldCheck size={19} />
          </div>
          <div>
            <span className="inline-flex items-center rounded-full bg-[#FFD60A] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#17140A] mb-1">
              {isApproved ? 'Subconta Asaas Ativa' : 'Finalize sua ativação no Asaas'}
            </span>
            <h3 className="text-base font-bold text-[#1D1D1F]">
              {isApproved
                ? 'Acesse sua conta Asaas sempre que quiser'
                : 'Subconta criada! Conclua sua senha e verificação no Asaas'}
            </h3>
            <p className="text-xs text-[#6E6E73] mt-1 leading-relaxed">
              {isApproved
                ? (isLinkContext
                  ? 'Seus recebimentos por link e online estão ativos. Você pode acompanhar saldos e transferências direto no painel do Asaas.'
                  : 'Seus recebimentos do site estão ativos. Você pode acompanhar saldos e transferências direto no painel do Asaas.')
                : (isLinkContext
                  ? 'O Asaas finaliza a criação da senha e a verificação de segurança pelo ambiente oficial deles. Assim que aprovar, a Cobrança por Link é liberada no PDV e no Fiado.'
                  : 'O Asaas finaliza a criação da senha e a verificação de segurança pelo ambiente oficial deles. Enquanto isso, as compras no site ficam em espera.')}
            </p>
          </div>
        </div>
      </div>

      {/* Orientações explícitas de SMS e E-mail/Spam */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-2xl bg-white border border-black/[0.06] p-3.5 flex items-start gap-2.5">
          <Mail size={16} className="text-[#9B7413] shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-[#1D1D1F]">Confira seu E-mail (Gmail e Spam)</p>
            <p className="text-[#6E6E73] mt-0.5 leading-relaxed">
              Procure a mensagem do <strong>Asaas</strong> na caixa de entrada e também na pasta de <strong>Spam / Lixo eletrônico</strong> para definir sua senha de acesso.
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-black/[0.06] p-3.5 flex items-start gap-2.5">
          <Smartphone size={16} className="text-[#9B7413] shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-[#1D1D1F]">Fique atento ao SMS no celular</p>
            <p className="text-[#6E6E73] mt-0.5 leading-relaxed">
              O Asaas também envia o código/link de confirmação pelo <strong>SMS</strong> do número cadastrado na subconta.
            </p>
          </div>
        </div>
      </div>

      {/* Ações diretas: Login Asaas + Suporte WhatsApp Volte */}
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <a
          href="https://www.asaas.com/login"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-5 py-3 text-xs font-bold text-[#FFD60A] transition-colors"
        >
          <span>Acessar minha conta no Asaas</span>
          <ExternalLink size={14} />
        </a>

        <a
          href={whatsappSuporte}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-4 py-3 text-xs font-bold text-emerald-900 transition-colors"
        >
          <MessageCircle size={14} />
          <span>Ajuda no WhatsApp Volte (41 99582-6663)</span>
        </a>
      </div>
    </div>
  )
}
