package com.tencent.supersonic.headless.api.pojo.request;

import com.tencent.supersonic.headless.api.pojo.SchemaItem;
import lombok.Data;

import java.util.ArrayList;
import java.util.List;

@Data
public class DomainReq extends SchemaItem {

    private Long parentId = 0L;

    private Integer isOpen = 0;

    private String icon;

    private List<String> viewers = new ArrayList<>();

    private List<String> viewOrgs = new ArrayList<>();

    private List<String> admins = new ArrayList<>();

    private List<String> adminOrgs = new ArrayList<>();

    public String getViewer() {
        return viewers == null ? null : String.join(",", viewers);
    }

    public String getViewOrg() {
        return viewOrgs == null ? null : String.join(",", viewOrgs);
    }

    public String getAdmin() {
        return admins == null ? null : String.join(",", admins);
    }

    public String getAdminOrg() {
        return adminOrgs == null ? null : String.join(",", adminOrgs);
    }
}
