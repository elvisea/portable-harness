import { All, Controller, Get, Module, Post } from "@nestjs/common";
import { moduleControllers, shadowedRoutes } from "./route-order";

@Controller("orders")
class GetOrderController {
  @Get(":id")
  handle() {}
}

@Controller("orders")
class ExportOrdersController {
  @Get("export")
  handle() {}
}

@Controller("orders")
class UpdateOrderController {
  @Post(":id")
  handle() {}
}

@Controller("orders")
class AnyOrderController {
  @All(":id")
  handle() {}
}

@Controller(["orders", "pedidos"])
class AliasedExportController {
  @Get(["export", "exportar"])
  handle() {}
}

@Controller()
class RootController {
  @Get()
  handle() {}
}

@Controller("orders")
class OrderLinesController {
  @Get(":id/lines")
  handle() {}
}

describe("shadowedRoutes", () => {
  it("acusa rota com parâmetro registrada antes da rota fixa", () => {
    expect(shadowedRoutes([GetOrderController, ExportOrdersController])).toEqual([
      "GET /orders/:id antes de GET /orders/export",
    ]);
  });

  it("aceita a rota fixa primeiro e ignora métodos diferentes", () => {
    expect(
      shadowedRoutes([ExportOrdersController, GetOrderController, UpdateOrderController]),
    ).toEqual([]);
  });

  it("trata @All como qualquer método", () => {
    expect(shadowedRoutes([AnyOrderController, ExportOrdersController])).toEqual([
      "ALL /orders/:id antes de GET /orders/export",
    ]);
  });

  it("expande paths em array do controller e da rota", () => {
    expect(shadowedRoutes([GetOrderController, AliasedExportController])).toEqual([
      "GET /orders/:id antes de GET /orders/export",
      "GET /orders/:id antes de GET /orders/exportar",
    ]);
  });

  it("não compara rotas de tamanhos diferentes nem acusa a rota raiz", () => {
    expect(shadowedRoutes([RootController, GetOrderController, OrderLinesController])).toEqual([]);
  });

  it("não acusa o mesmo parâmetro dos dois lados", () => {
    expect(shadowedRoutes([GetOrderController, GetOrderController])).toEqual([]);
  });
});

describe("moduleControllers", () => {
  @Module({ controllers: [ExportOrdersController, GetOrderController] })
  class OrdersModule {}

  it("lê o array controllers do @Module, na ordem", () => {
    expect(moduleControllers(OrdersModule)).toEqual([ExportOrdersController, GetOrderController]);
    expect(shadowedRoutes(moduleControllers(OrdersModule))).toEqual([]);
  });
});
