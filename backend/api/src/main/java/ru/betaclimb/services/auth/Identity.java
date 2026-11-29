package ru.betaclimb.services.auth;

public record Identity(String provider, String subject, String email, String name) {
}
