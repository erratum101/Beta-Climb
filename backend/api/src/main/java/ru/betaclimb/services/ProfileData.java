package ru.betaclimb.services;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Builder;
import org.hibernate.validator.constraints.UniqueElements;

import java.util.List;

@Builder
public record ProfileData(
        @NotNull @Size(max = 24) String nickname,
        @Min(120) @Max(250) Integer heightCm,
        @Min(35) @Max(200) Integer weightKg,
        @Min(4) @Max(101) Integer ageYears,
        @Pattern(regexp = "lt1m|m1to3|m3to6|m6to12|gt1y|m1to6|y1to2|y3to5|gt5y") String experience,
        @NotNull @Size(max = 3) @UniqueElements
        List<@NotNull @Pattern(regexp = "bouldering|lead|speed") String> disciplines,
        @Pattern(regexp = "novice|amateur|advanced|expert") String maxGrade,
        @Pattern(regexp = "male|female") String gender,
        @NotNull @AssertTrue Boolean consentAccepted
) {
}
