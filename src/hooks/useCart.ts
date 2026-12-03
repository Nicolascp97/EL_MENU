'use client'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Product } from '@/types/database'

type CartItem = {
  product: Product
  qty: number
}

type CartStore = {
  items: CartItem[]
  isOpen: boolean
  cartMode: 'minorista' | 'mayorista'
  addItem: (product: Product, wholesaleMode?: boolean) => void
  removeItem: (productId: string) => void
  updateQty: (productId: string, qty: number) => void
  refreshProducts: (fresh: (Partial<Product> & { id: string })[]) => void
  clearCart: () => void
  toggleCart: () => void
  total: () => number
  itemPrice: (product: Product) => number
}

export const useCart = create<CartStore>()(
  persist(
    (set, get) => ({
      items: [],
      isOpen: false,
      cartMode: 'minorista',

      addItem: (product, wholesaleMode = false) => {
        // Modo del carrito: con el carrito vacío lo fija el catálogo desde el que
        // se agrega. Con productos dentro, un carrito mayorista NUNCA vuelve a
        // minorista por agregar algo desde el home, una receta o /catalogo: antes
        // eso cambiaba en silencio todos los precios mayoristas a precio detalle.
        const items = get().items
        if (items.length === 0) {
          set({ cartMode: wholesaleMode ? 'mayorista' : 'minorista' })
        } else if (wholesaleMode) {
          set({ cartMode: 'mayorista' })
        }
        const existing = items.find(i => i.product.id === product.id)
        if (existing) {
          set({ items: items.map(i => i.product.id === product.id ? { ...i, qty: i.qty + 1 } : i) })
        } else {
          set({ items: [...items, { product, qty: 1 }] })
        }
      },

      removeItem: (productId) => {
        set({ items: get().items.filter(i => i.product.id !== productId) })
      },

      updateQty: (productId, qty) => {
        if (qty <= 0) {
          get().removeItem(productId)
          return
        }
        set({ items: get().items.map(i => i.product.id === productId ? { ...i, qty } : i) })
      },

      // Reemplaza la copia guardada de cada producto por la actual de la base.
      // El carrito vive en localStorage con el producto completo (precio
      // incluido); si el precio cambió desde que se agregó, el checkout
      // mostraría un monto distinto al que cobra el servidor.
      refreshProducts: (fresh) => {
        const byId = new Map(fresh.map(p => [p.id, p]))
        set({
          items: get().items.map(i => {
            const p = byId.get(i.product.id)
            return p ? { ...i, product: { ...i.product, ...p } } : i
          }),
        })
      },

      clearCart: () => set({ items: [], cartMode: 'minorista' }),

      toggleCart: () => set({ isOpen: !get().isOpen }),

      // Precio efectivo de un producto según el modo del carrito
      itemPrice: (product) => {
        const isWholesale = get().cartMode === 'mayorista' && product.price_wholesale != null
        return isWholesale ? product.price_wholesale! : product.price
      },

      total: () =>
        get().items.reduce((sum, i) => sum + get().itemPrice(i.product) * i.qty, 0),
    }),
    { name: 'elmenu-cart' }
  )
)
