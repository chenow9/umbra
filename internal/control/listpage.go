package control

import (
	"net/http"
	"strconv"
	"strings"
)

const (
	defaultPageSize = 10
	maxPageSize     = 100
)

func parsePage(r *http.Request) (page, size int, paged bool) {
	q := r.URL.Query()
	if q.Get("page") == "" && q.Get("size") == "" {
		return 1, 0, false
	}
	page = atoiDefault(q.Get("page"), 1)
	size = atoiDefault(q.Get("size"), defaultPageSize)
	if page < 1 {
		page = 1
	}
	if size <= 0 {
		size = defaultPageSize
	}
	if size > maxPageSize {
		size = maxPageSize
	}
	return page, size, true
}

func atoiDefault(s string, d int) int {
	if s == "" {
		return d
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		return d
	}
	return n
}

func slicePage[T any](all []T, page, size int) []T {
	if size <= 0 {
		return all
	}
	n := len(all)
	pages := (n + size - 1) / size
	if pages < 1 {
		pages = 1
	}
	if page > pages {
		page = pages
	}
	if page < 1 {
		page = 1
	}
	start := (page - 1) * size
	if start >= n {
		return []T{}
	}
	end := start + size
	if end > n {
		end = n
	}
	return all[start:end]
}

func writeList[T any](w http.ResponseWriter, all []T, page, size int, paged bool) {
	if !paged {
		writeJSON(w, all)
		return
	}
	n := len(all)
	pages := (n + size - 1) / size
	if pages < 1 {
		pages = 1
	}
	if page > pages {
		page = pages
	}
	writeJSON(w, map[string]any{
		"items": slicePage(all, page, size),
		"total": n,
		"page":  page,
		"size":  size,
	})
}

func asString(v any) string {
	if v == nil {
		return ""
	}
	s, _ := v.(string)
	return s
}

func asStringSlice(v any) []string {
	if v == nil {
		return nil
	}
	s, _ := v.([]string)
	return s
}

func filterNodeViews(views []map[string]any, q, status, os, tag string) []map[string]any {
	q = strings.ToLower(strings.TrimSpace(q))
	status = strings.TrimSpace(status)
	os = strings.TrimSpace(os)
	tag = strings.ToLower(strings.TrimSpace(tag))
	if q == "" && status == "" && os == "" && tag == "" {
		return views
	}
	out := make([]map[string]any, 0, len(views))
	for _, v := range views {
		if status != "" && asString(v["status"]) != status {
			continue
		}
		if os != "" && asString(v["os"]) != os {
			continue
		}
		tags := asStringSlice(v["tags"])
		if tag != "" {
			matched := false
			for _, t := range tags {
				if strings.ToLower(t) == tag {
					matched = true
					break
				}
			}
			if !matched {
				continue
			}
		}
		if q != "" {
			parts := []string{
				asString(v["name"]), asString(v["comment"]), asString(v["addr"]),
				asString(v["os"]), asString(v["arch"]),
			}
			parts = append(parts, tags...)
			blob := strings.ToLower(strings.Join(parts, " "))
			if !strings.Contains(blob, q) {
				continue
			}
		}
		out = append(out, v)
	}
	return out
}

func filterMappingViews(views []map[string]any, q, nodeID, proto, mode, reach string) []map[string]any {
	q = strings.ToLower(strings.TrimSpace(q))
	nodeID = strings.TrimSpace(nodeID)
	proto = strings.TrimSpace(proto)
	mode = strings.TrimSpace(mode)
	reach = strings.TrimSpace(reach)
	if q == "" && nodeID == "" && proto == "" && mode == "" && reach == "" {
		return views
	}
	out := make([]map[string]any, 0, len(views))
	for _, v := range views {
		if nodeID != "" && asString(v["nodeId"]) != nodeID {
			continue
		}
		if proto != "" && asString(v["proto"]) != proto {
			continue
		}
		if mode != "" && asString(v["mode"]) != mode {
			continue
		}
		if reach != "" && asString(v["reach"]) != reach {
			continue
		}
		if q != "" {
			blob := strings.ToLower(strings.Join([]string{
				asString(v["name"]), asString(v["nodeName"]), asString(v["proto"]),
				asString(v["mode"]), asString(v["localHost"]), asString(v["reach"]),
			}, " "))
			if !strings.Contains(blob, q) {
				continue
			}
		}
		out = append(out, v)
	}
	return out
}

var auditActionLabels = map[string]string{
	"node.create":      "登记节点",
	"node.update":      "修改节点",
	"node.delete":      "删除节点",
	"node.enroll":      "登记节点",
	"node.offline":     "节点离线",
	"node.rotate":      "轮换凭证",
	"node.hello":       "同步节点配置",
	"mapping.ack":      "节点已确认配置",
	"mapping.ack_fail": "节点未能确认配置",
	"acl.drop":         "来源不允许",
	"mapping.push":     "下发服务配置",
	"mapping.probe":    "探测服务",
	"mapping.knock":    "临时放行",
	"mapping.visit":    "凭证访问",
	"visitor.issue":    "签发访问凭证",
	"visitor.revoke":   "撤销访问凭证",
	"node.disconnect":  "节点离线",
	"node.revoke":      "吊销凭证",
	"mapping.create":   "新建服务",
	"mapping.update":   "修改服务",
	"mapping.policy":   "更新服务策略",
	"mapping.delete":   "删除服务",
	"mapping.enable":   "启用服务",
	"mapping.disable":  "停用服务",
	"demo.run":         "连通性探测",
}

func auditActionGroup(action string) string {
	switch action {
	case "node.enroll":
		return "node.create"
	case "node.disconnect":
		return "node.offline"
	default:
		return action
	}
}

func filterAuditViews(views []map[string]any, q, action string) []map[string]any {
	q = strings.ToLower(strings.TrimSpace(q))
	action = strings.TrimSpace(action)
	if q == "" && action == "" {
		return views
	}
	out := make([]map[string]any, 0, len(views))
	for _, v := range views {
		act := asString(v["action"])
		if action != "" && auditActionGroup(act) != auditActionGroup(action) {
			continue
		}
		if q != "" {
			blob := strings.ToLower(strings.Join([]string{
				act, auditActionLabels[act], asString(v["target"]), asString(v["targetName"]),
				asString(v["detail"]), asString(v["actor"]),
			}, " "))
			if !strings.Contains(blob, q) {
				continue
			}
		}
		out = append(out, v)
	}
	return out
}
