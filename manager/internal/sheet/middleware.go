package sheet

import (
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

func AuthMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		authHeader := c.GetHeader("Authorization")
		if authHeader == "" {
			c.JSON(http.StatusUnauthorized, Response{Code: 401, Msg: "missing authorization header"})
			c.Abort()
			return
		}

		parts := strings.SplitN(authHeader, " ", 2)
		if !(len(parts) == 2 && parts[0] == "Bearer") {
			c.JSON(http.StatusUnauthorized, Response{Code: 401, Msg: "invalid authorization format"})
			c.Abort()
			return
		}

		tokenString := parts[1]
		token, err := jwt.Parse(tokenString, func(token *jwt.Token) (interface{}, error) {
			return jwtSecret, nil
		})

		if err != nil || !token.Valid {
			c.JSON(http.StatusUnauthorized, Response{Code: 401, Msg: "invalid token"})
			c.Abort()
			return
		}

		claims, ok := token.Claims.(jwt.MapClaims)
		if !ok {
			c.JSON(http.StatusUnauthorized, Response{Code: 401, Msg: "invalid token claims"})
			c.Abort()
			return
		}

		userID := int(claims["user_id"].(float64))
		c.Set("user_id", userID)
		c.Next()
	}
}

// DeviceAuthMiddleware 校验 TV 设备密钥，仅允许更新节拍等设备侧写接口。
func DeviceAuthMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		secret := strings.TrimSpace(os.Getenv("TV_DEVICE_SECRET"))
		if secret == "" {
			c.JSON(http.StatusServiceUnavailable, Response{Code: 503, Msg: "tv device secret not configured"})
			c.Abort()
			return
		}
		token := strings.TrimSpace(c.GetHeader("X-TV-Device-Token"))
		if token == "" || token != secret {
			c.JSON(http.StatusUnauthorized, Response{Code: 401, Msg: "invalid device token"})
			c.Abort()
			return
		}
		c.Next()
	}
}
