package ru.betaclimb.services;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.List;

public record ConfirmedRoute(
        @NotBlank @Size(max = 50) String name,
        @NotNull @Size(max = 50) String grade,
        @NotNull @DecimalMin("0") @DecimalMax("60") Double frameSec,
        @NotNull @Size(min = 1, max = 1000) List<@NotNull @Valid Hold> holds
) {
    @JsonIgnore
    @AssertTrue
    public boolean isSelectionUnique() {
        return holds == null || holds.stream()
                .filter(java.util.Objects::nonNull)
                .map(Hold::id)
                .distinct()
                .count() == holds.size();
    }

    public record Hold(
            @NotBlank @Pattern(regexp = "[A-Za-z0-9_-]{1,64}") String id,
            @NotNull @Size(min = 4, max = 4) List<@NotNull @DecimalMin("0") @DecimalMax("1") Double> bbox,
            @NotNull @Pattern(regexp = "red|orange|yellow|green|cyan|blue|purple|pink|white|black|gray|unknown") String color,
            @Size(min = 3, max = 64) List<@NotNull @Size(min = 2, max = 2)
                    List<@NotNull @DecimalMin("0") @DecimalMax("1") Double>> polygon
    ) {
        @JsonIgnore
        @AssertTrue
        public boolean isBoxOrdered() {
            return bbox == null || bbox.size() != 4 || bbox.stream().anyMatch(java.util.Objects::isNull)
                    || (bbox.get(0) < bbox.get(2) && bbox.get(1) < bbox.get(3));
        }

        @JsonIgnore
        @AssertTrue
        public boolean isPolygonInsideBox() {
            if (polygon == null || bbox == null || bbox.size() != 4 || bbox.stream().anyMatch(java.util.Objects::isNull)) {
                return true;
            }

            for (var point : polygon) {
                if (point == null || point.size() != 2 || point.stream().anyMatch(java.util.Objects::isNull)) {
                    return false;
                }
                if (point.get(0) < bbox.get(0) || point.get(0) > bbox.get(2)
                        || point.get(1) < bbox.get(1) || point.get(1) > bbox.get(3)) {
                    return false;
                }
            }

            return true;
        }
    }
}
