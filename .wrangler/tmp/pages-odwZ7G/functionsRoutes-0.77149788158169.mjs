import { onRequest as __api_js_onRequest } from "I:\\AI游戏\\元素仙途\\functions\\api.js"

export const routes = [
    {
      routePath: "/api",
      mountPath: "/",
      method: "",
      middlewares: [],
      modules: [__api_js_onRequest],
    },
  ]