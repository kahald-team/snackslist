import { DurableObject } from 'cloudflare:workers';
import { fetchProduct } from '../server/product.js';

/** Reads one Lotte page. It runs in a Durable Object because the free Worker CPU limit is only 10 ms. */
export class LotteReader extends DurableObject {
  async read(url) {
    try {
      return { product: await fetchProduct(url) };
    } catch (error) {
      // Custom error fields do not survive RPC, so return them as data.
      const status = error.statusCode || 502;
      return {
        error: {
          status,
          message: error.statusCode ? error.message : 'Không thể tải trang sản phẩm Lotte Mart.'
        }
      };
    }
  }
}
