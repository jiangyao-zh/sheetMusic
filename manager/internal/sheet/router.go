package sheet

import (
	"github.com/gin-gonic/gin"
)

func RegisterRoutes(r *gin.Engine, handler *Handler) {
	api := r.Group("/api")
	{
		api.POST("/auth/login", handler.Login)
		api.GET("/sheets/external", handler.ListExternal)
		api.GET("/works/external", handler.ListExternalWorks)
		api.GET("/works/external/:key/score", DeviceAuthMiddleware(), handler.TVScore)
		api.PUT("/sheets/external/:id/metronome", DeviceAuthMiddleware(), handler.UpdateMetronome)

		protected := api.Group("")
		protected.Use(AuthMiddleware())
		{
			protected.POST("/sheets", handler.UploadSheet)
			protected.GET("/sheets", handler.ListSheets)
			protected.GET("/scores", handler.ListScores)
			protected.GET("/scores/:key", handler.PreviewScore)
			protected.PUT("/sheets/:id/sort", handler.SortSheet)
			protected.PUT("/sheets/:id", handler.RenameSheet)
			protected.DELETE("/sheets/:id", handler.DeleteSheet)
			protected.GET("/works", handler.ListWorks)
			protected.POST("/works", handler.CreateWork)
			protected.PUT("/works/:id", handler.UpdateWork)
			protected.PUT("/works/:id/sort", handler.SortWork)
			protected.DELETE("/works/:id", handler.DeleteWork)
			protected.POST("/works/:id/accompaniments", handler.UploadAccompaniment)
			protected.PUT("/works/:id/accompaniments/:accId/default", handler.SetDefaultAccompaniment)
			protected.DELETE("/accompaniments/:id", handler.DeleteAccompaniment)
		}
	}
}
