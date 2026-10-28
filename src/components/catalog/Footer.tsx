import Link from 'next/link'

export default function Footer() {
  return (
    <footer className="bg-[#1B2B1E] text-white/70 pt-16 pb-8 mt-14 border-t border-white/5">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10 pb-12 border-b border-white/10">
          {/* Brand */}
          <div className="space-y-4">
            <Link href="/" className="inline-block">
              <img src="/logo/elmenu-white.png" alt="El Menú" className="h-16 w-auto" />
            </Link>
            <p className="text-sm leading-relaxed max-w-xs text-white/70">
              Hay cosas que no se apuran: la fruta madura en la rama, el campo despierta de mañana. Nosotros solo los traemos frescos hasta ti.
            </p>
            <div className="flex items-center gap-2.5 pt-1">
              <a
                href="https://www.instagram.com/el_menu._"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#52B788] flex items-center justify-center text-white transition-colors"
              >
                <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                  <rect x="2" y="2" width="20" height="20" rx="5" />
                  <path d="M16 11.37A4 4 0 1112.63 8 4 4 0 0116 11.37z" />
                  <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                </svg>
              </a>
              <a
                href="https://www.facebook.com/share/17gVgD319J/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#52B788] flex items-center justify-center text-white transition-colors"
              >
                <svg width="16" height="16" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M18 2h-3a5 5 0 00-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 011-1h3z" />
                </svg>
              </a>
              <a
                href="https://wa.me/56954952395"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="WhatsApp"
                className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#52B788] flex items-center justify-center text-white transition-colors"
              >
                <svg width="18" height="18" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                </svg>
              </a>
            </div>
          </div>

          {/* Col 1: Tienda */}
          <div>
            <h5 className="text-white font-bold text-xs uppercase tracking-wider mb-4">Tienda</h5>
            <ul className="space-y-2.5 text-sm">
              <li><Link href="/catalogo?cat=verduras" className="hover:text-white transition-colors">Verduras</Link></li>
              <li><Link href="/catalogo?cat=frutas" className="hover:text-white transition-colors">Frutas</Link></li>
              <li><Link href="/catalogo?cat=hierbas" className="hover:text-white transition-colors">Hierbas</Link></li>
              <li><Link href="/catalogo" className="hover:text-white transition-colors">Catálogo completo</Link></li>
              <li><Link href="/mayorista" className="hover:text-white transition-colors">Mayorista</Link></li>
            </ul>
          </div>

          {/* Col 2: Ayuda */}
          <div>
            <h5 className="text-white font-bold text-xs uppercase tracking-wider mb-4">Ayuda</h5>
            <ul className="space-y-2.5 text-sm">
              <li><a href="https://wa.me/56954952395?text=Hola!%20%C2%BFC%C3%B3mo%20funciona%20el%20pedido%3F" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">¿Cómo comprar?</a></li>
              <li><a href="https://wa.me/56954952395?text=Hola!%20%C2%BFA%20qu%C3%A9%20comunas%20despachan%3F" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">Zonas de despacho</a></li>
              <li><Link href="/mi-cuenta#pedidos" className="hover:text-white transition-colors">Seguir mi pedido</Link></li>
              <li><a href="https://wa.me/56954952395?text=Hola!%20Tengo%20una%20pregunta" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">Preguntas frecuentes</a></li>
              <li><a href="https://wa.me/56954952395?text=Hola!%20Necesito%20cambiar%20un%20producto" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">Garantía de frescura</a></li>
            </ul>
          </div>

          {/* Col 3: Contacto */}
          <div>
            <h5 className="text-white font-bold text-xs uppercase tracking-wider mb-4">Contacto</h5>
            <ul className="space-y-2.5 text-sm">
              <li><a href="https://maps.google.com/?q=Los+Olmos+3967+Macul" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">Los Olmos 3967, Macul</a></li>
              <li><a href="https://wa.me/56954952395" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">+56 9 5495 2395</a></li>
              <li><a href="mailto:verdurerias.elmenu@gmail.com" className="hover:text-white transition-colors">verdurerias.elmenu@gmail.com</a></li>
              <li className="text-white/50 text-xs pt-1">Lun–Sáb · 08:30 a 21:00</li>
              <li className="text-white/50 text-xs">Dom · 09:00 a 15:00</li>
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="pt-7 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm text-white/60">
          <div>© 2026 El Menú SpA · Todos los derechos reservados</div>

          <div className="flex items-center gap-1.5 flex-wrap justify-center sm:justify-end text-center sm:text-right">
            <span>¿Buscas digitalizar tu negocio con una plataforma web?</span>
            <a
              href="https://www.sistemasnexo.cl"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-white hover:text-[#52B788] transition-colors inline-flex items-center gap-1 group"
            >
              <span>
                Por{' '}
                <strong className="font-semibold text-[#52B788] group-hover:underline underline-offset-2">
                  Sistemas Nexo
                </strong>
              </span>
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform"
                aria-hidden="true"
              >
                <line x1="7" y1="17" x2="17" y2="7" />
                <polyline points="7 7 17 7 17 17" />
              </svg>
            </a>
          </div>
        </div>
      </div>
    </footer>
  )
}
