package sheet

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
)

func (h *Handler) ListWorks(c *gin.Context) {
	works, err := h.svc.ListWorks()
	if err != nil {
		c.JSON(http.StatusInternalServerError, Response{Code: 500, Msg: err.Error()})
		return
	}
	c.JSON(http.StatusOK, Response{Code: 200, Msg: "success", Data: works})
}

func (h *Handler) CreateWork(c *gin.Context) {
	var req SaveWorkRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "invalid parameters"})
		return
	}
	work, err := h.svc.CreateWork(req.Title, req.SheetIDs)
	if err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: err.Error()})
		return
	}
	c.JSON(http.StatusOK, Response{Code: 200, Msg: "success", Data: work})
}

func (h *Handler) UpdateWork(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "invalid id"})
		return
	}
	var req SaveWorkRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "invalid parameters"})
		return
	}
	work, err := h.svc.UpdateWork(id, req.Title, req.SheetIDs)
	if err != nil {
		status := http.StatusBadRequest
		if err.Error() == "work not found" {
			status = http.StatusNotFound
		}
		c.JSON(status, Response{Code: status, Msg: err.Error()})
		return
	}
	c.JSON(http.StatusOK, Response{Code: 200, Msg: "success", Data: work})
}

func (h *Handler) SortWork(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "invalid id"})
		return
	}
	var req SortSheetRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.SortOrder == nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "invalid parameters"})
		return
	}
	if err := h.svc.UpdateWorkSort(id, *req.SortOrder); err != nil {
		status := http.StatusInternalServerError
		if err.Error() == "work not found" {
			status = http.StatusNotFound
		}
		c.JSON(status, Response{Code: status, Msg: err.Error()})
		return
	}
	c.JSON(http.StatusOK, Response{Code: 200, Msg: "success"})
}

func (h *Handler) DeleteWork(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "invalid id"})
		return
	}
	if err := h.svc.DeleteWork(id); err != nil {
		status := http.StatusInternalServerError
		if err.Error() == "work not found" {
			status = http.StatusNotFound
		}
		c.JSON(status, Response{Code: status, Msg: err.Error()})
		return
	}
	c.JSON(http.StatusOK, Response{Code: 200, Msg: "success"})
}

func (h *Handler) UploadAccompaniment(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "invalid id"})
		return
	}
	file, err := c.FormFile("file")
	if err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "missing file"})
		return
	}
	title := c.PostForm("title")
	makeDefault := c.PostForm("is_default") == "1" || c.PostForm("is_default") == "true"
	item, err := h.svc.UploadAccompaniment(id, title, file, makeDefault)
	if err != nil {
		status := http.StatusBadRequest
		if err.Error() == "work not found" {
			status = http.StatusNotFound
		}
		c.JSON(status, Response{Code: status, Msg: err.Error()})
		return
	}
	c.JSON(http.StatusOK, Response{Code: 200, Msg: "success", Data: item})
}

func (h *Handler) SetDefaultAccompaniment(c *gin.Context) {
	workID, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "invalid id"})
		return
	}
	accID, err := strconv.Atoi(c.Param("accId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "invalid id"})
		return
	}
	if err := h.svc.SetDefaultAccompaniment(workID, accID); err != nil {
		status := http.StatusBadRequest
		if err.Error() == "work not found" || err.Error() == "accompaniment not found" {
			status = http.StatusNotFound
		}
		c.JSON(status, Response{Code: status, Msg: err.Error()})
		return
	}
	c.JSON(http.StatusOK, Response{Code: 200, Msg: "success"})
}

func (h *Handler) DeleteAccompaniment(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, Response{Code: 400, Msg: "invalid id"})
		return
	}
	if err := h.svc.DeleteAccompaniment(id); err != nil {
		status := http.StatusInternalServerError
		if err.Error() == "accompaniment not found" {
			status = http.StatusNotFound
		}
		c.JSON(status, Response{Code: status, Msg: err.Error()})
		return
	}
	c.JSON(http.StatusOK, Response{Code: 200, Msg: "success"})
}

func (h *Handler) ListExternalWorks(c *gin.Context) {
	works, err := h.svc.ListExternalWorks()
	if err != nil {
		c.JSON(http.StatusInternalServerError, Response{Code: 500, Msg: err.Error()})
		return
	}
	for i, work := range works {
		if _, manifest, err := currentScore(work); err == nil {
			works[i].ScoreVersion = manifest.XMLHash
		}
	}
	c.JSON(http.StatusOK, Response{Code: 200, Msg: "success", Data: works})
}
